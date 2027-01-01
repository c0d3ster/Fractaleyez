import type * as THREE from 'three'

import { perfProbe } from '../perf'
import { videoFrameSignal } from '../video-frame-signal'
import { checkGpu } from './check-gpu'
import { MaskError, MaskFailure } from './mask-error'
import { putMask } from './mask-texture'
import { hasPeople, Mask } from './masks'
import { isMaskResponse, MaskRequest, MaskResponse } from './messages'
import { isModelCached } from './model-cache'
import { ModelPreload } from './model-preload'
import type { CameraFrame, MaskedFrame, PersonMaskSource } from './person-mask-source'
import { WorkerCode } from './worker-code'

// webpack.config.js keeps the chunk of this name in one file.
const workerCode = new WorkerCode(/* webpackChunkName: "person-mask-worker" */ new URL('./person-mask.worker.ts', import.meta.url))

const lightWorkerCode = new WorkerCode(/* webpackChunkName: "light-mask-worker" */ new URL('./light-mask.worker.ts', import.meta.url))

// How long the worker may go without a sign of life. Loading includes starting the model, which reports nothing while it compiles, and
// lasts until the first mask.
const LOADING_TIMEOUT_MS = 60_000
const FRAME_TIMEOUT_MS = 2000
// Time is counted per drawn frame, at most this much each, so a hidden tab or a laptop that slept is not taken for a stuck worker.
const MAX_STEP_MS = 100

export type PersonMaskState =
  | { status: 'idle' }
  /** Bytes downloaded. With all of them in, the model is starting. `total` is 0 until the first arrive. */
  | { status: 'loading'; loaded: number; total: number }
  | { status: 'ready' }
  | { status: 'failed'; reason: MaskFailure; message: string }

/** A copy of the camera's current frame that a worker can take, or null when it has none to give. Raw pixels (ImageData) are not supported. */
export const captureFrame = (frame: CameraFrame): VideoFrame | null => {
  if ('data' in frame) return null
  try {
    return new VideoFrame(frame, { timestamp: Math.round(performance.now() * 1000) })
  } catch {
    return null
  }
}

/** What PeopleRegions asks of the model. The real one is WorkerPersonMask, and FakeMaskModel stands in for it. */
export type PeopleMaskModel = Pick<WorkerPersonMask, 'start' | 'stop' | 'getState' | 'update' | 'idle' | 'getLatest' | 'preload' | 'prepareOffline'> & {
  /** Only a model with a lighter one to go to has these (ModelPicker). */
  lighten?: () => void
  canLighten?: () => boolean
  preferLight?: (isPreferred: boolean) => void
  isSwitching?: () => boolean
  tryFull?: () => void
  isTrying?: () => boolean
  isLight?: () => boolean
}

/**
 * Finds people with the real model, in a worker. Nothing is downloaded and no worker exists until `start`. It works on one frame at a time
 * and always the newest: frames that come while it is busy are skipped, never queued. At most two copies of camera frames are held, the one
 * on show and the one being worked on. Any failure ends it (no mask, so every region draws as Everywhere) until `start` is called again.
 */
export class WorkerPersonMask implements PersonMaskSource {
  private worker: Worker | null = null
  private readonly preloading: ModelPreload
  private state: PersonMaskState = { status: 'idle' }
  private readonly listeners = new Set<() => void>()
  private latest: MaskedFrame<VideoFrame> | null = null
  private texture: THREE.DataTexture | null = null
  private isBusy = false
  // Off once the camera has gone, so the mask still being made for its last frame is thrown away.
  private isWanted = false
  private silentMs = 0
  // The camera picture is held only once there is a mask, so until the first one a slow worker freezes nothing and gets longer.
  private hasAnswered = false
  // When the frame sent last came from the camera.
  private sentArrival: number | null = null
  private sentFrame: CameraFrame | null = null

  isLight = (): boolean => this.usesLight

  /** `filesUrl` is where the hosted model files are: the R2 bucket's public URL. */
  constructor(
    private readonly filesUrl: string = process.env.R2_PUBLIC_URL ?? '',
    private readonly code: WorkerCode = workerCode,
    private readonly usesLight = false,
  ) {
    this.preloading = new ModelPreload(code)
  }

  /** Whether the model's files are kept here, so `start` downloads nothing. */
  isDownloaded = async (): Promise<boolean> => this.filesUrl !== '' && isModelCached(this.filesUrl)

  /**
   * Makes `start` work with no network later on, where the model was downloaded before; without it nothing is requested. Resolves to
   * false when that failed and is worth another try.
   */
  prepareOffline = async (): Promise<boolean> => {
    if (!(await this.isDownloaded())) return true
    return this.code.hold()
  }

  /** `prepareOffline`, tried again when the network is back if it failed. The same listener is never added twice. */
  private holdForOffline = async (): Promise<void> => {
    if (!(await this.prepareOffline())) window.addEventListener('online', this.holdForOffline, { once: true })
  }

  /** Downloads the model for later, without starting it (see ModelPreload). */
  preload = (): void => {
    if (!this.worker && !this.usesLight) this.preloading.start(this.filesUrl)
  }

  /** Downloads and starts the model, unless that is already done or under way. After a failure it tries again. */
  start = (): void => {
    if (this.worker) return
    if (!this.filesUrl && !this.usesLight) return this.fail('no-address', 'This build does not say where the model is (R2_PUBLIC_URL)')
    if (typeof Worker === 'undefined' || typeof VideoFrame === 'undefined') return this.fail('worker', 'This browser cannot send camera frames to a worker')
    this.silentMs = 0
    try {
      const worker = new Worker(this.code.getUrl())
      worker.onmessage = ({ data }: MessageEvent<unknown>): void => {
        if (worker === this.worker && isMaskResponse(data)) this.receive(data)
      }
      worker.onerror = ({ message }): void => {
        if (worker === this.worker) this.fail('worker', message || 'The mask worker did not load')
      }
      this.worker = worker
      this.setState({ status: 'loading', loaded: 0, total: 0 })
      this.open(worker)
    } catch (error) {
      this.fail('worker', error instanceof Error ? error.message : String(error))
    }
  }

  /** Lets go of the model, its GPU memory and every camera frame. */
  stop = (): void => {
    this.release()
    this.setState({ status: 'idle' })
  }

  getState = (): PersonMaskState => this.state

  /** Calls back on every change of state, download progress included. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  update = (frame: CameraFrame | null, deltaTime: number, arrivedAt = performance.now()): void => {
    if (!this.worker) return
    if (!frame) {
      this.isWanted = false
      this.dropLatest()
    }
    const isNew = frame !== null && (arrivedAt !== this.sentArrival || frame !== this.sentFrame)
    if (this.isStuck(isNew, deltaTime)) return this.fail('timeout', 'The mask worker stopped answering')
    if (!isNew || this.isBusy || this.state.status !== 'ready') return
    const copy = captureFrame(frame)
    if (!copy) return
    this.isBusy = true
    this.isWanted = true
    this.sentArrival = arrivedAt
    this.sentFrame = frame
    perfProbe.stamp('people.sent')
    this.send({ type: 'frame', frame: copy }, [copy])
  }

  /** In place of `update` while there is no picture to look at but one is coming: the last mask stays, and time counts for a worker that hangs. */
  idle = (deltaTime: number): void => {
    if (this.worker && this.isStuck(false, deltaTime)) this.fail('timeout', 'The mask worker stopped answering')
  }

  getLatest = (): MaskedFrame<VideoFrame> | null => this.latest

  dispose = (): void => {
    this.stop()
    this.listeners.clear()
    this.texture?.dispose()
    this.texture = null
  }

  /**
   * Opens the model, after a preload under way has ended: its files are then in the cache, so nothing is downloaded twice. The preload did not
   * check the GPU, so that is done before its progress counts, since progress is what opens the camera (PeopleRegions).
   */
  private open = (worker: Worker): void => {
    const send = (): void => {
      if (worker === this.worker) this.send({ type: 'open', filesUrl: this.filesUrl })
    }
    let isGpuFine = false
    const preload = this.preloading.join(({ loaded, total }) => {
      if (isGpuFine && worker === this.worker) this.receive({ type: 'progress', loaded, total })
    })
    if (!preload) return send()
    checkGpu().then(() => {
      isGpuFine = true
      return preload.then(send)
    }).catch((error: unknown) => {
      if (worker === this.worker) this.fail(error instanceof MaskError ? error.reason : 'no-adapter', error instanceof Error ? error.message : String(error))
    })
  }

  private isStuck = (hasNewFrame: boolean, deltaTime: number): boolean => {
    const isLoading = this.state.status === 'loading'
    // Nothing to wait for. A camera that only gives frames that cannot be copied does count, or its picture would stay frozen.
    if (!isLoading && !this.isBusy && !hasNewFrame) {
      this.silentMs = 0
      return false
    }
    this.silentMs += Math.min(deltaTime, MAX_STEP_MS)
    return this.silentMs > (this.hasAnswered ? FRAME_TIMEOUT_MS : LOADING_TIMEOUT_MS)
  }

  private receive = (response: MaskResponse): void => {
    this.silentMs = 0
    if (response.type === 'failed') return this.fail(response.reason, response.message)
    if (response.type === 'ready') {
      void this.holdForOffline()
      return this.setState({ status: 'ready' })
    }
    // Only ModelPreload's own worker says this.
    if (response.type === 'downloaded') return
    if (response.type === 'progress') return this.setState({ status: 'loading', loaded: response.loaded, total: response.total })
    this.isBusy = false
    this.hasAnswered = true
    perfProbe.since('people.sent', 'people.model')
    if (!this.isWanted || this.sentArrival === null || this.sentFrame === null) return response.frame.close()
    const isAnyone = hasPeople(response.mask)
    // An empty mask leaves the last person's in the texture for their fade out, unless that one is from before the camera was away.
    const kept = this.texture && this.latest && !isAnyone ? { mask: this.texture, cells: this.latest.cells } : null
    const { mask, cells } = kept ?? { mask: this.show(response.mask), cells: response.mask }
    this.dropLatest()
    this.latest = { frame: response.frame, takenFrom: this.sentFrame, mask, cells, people: isAnyone ? response.people : [], hasPeople: isAnyone, arrivedAt: this.sentArrival }
    // The camera picture changes with it, so the draw loop may draw it ahead of the frame cap like a clip's new frame.
    videoFrameSignal.mark()
  }

  /** Puts a mask in the texture, which is replaced only when the size changes. */
  private show = (mask: Mask): THREE.DataTexture => {
    this.texture = putMask(this.texture, mask)
    return this.texture
  }

  private send = (request: MaskRequest, transfer: Transferable[] = []): void => this.worker?.postMessage(request, transfer)

  private dropLatest = (): void => {
    this.latest?.frame.close()
    this.latest = null
  }

  private release = (): void => {
    // Ends the frame it was working on too.
    this.worker?.terminate()
    this.worker = null
    this.isBusy = false
    this.isWanted = false
    this.hasAnswered = false
    this.sentArrival = null
    this.sentFrame = null
    this.dropLatest()
  }

  private fail = (reason: MaskFailure, message: string): void => {
    this.release()
    // It may have been waiting for a preload that stalled. The next start then downloads by itself.
    this.preloading.cancel()
    console.warn(`The people model stopped: ${message}`)
    this.setState({ status: 'failed', reason, message })
  }

  private setState = (state: PersonMaskState): void => {
    this.state = state
    this.listeners.forEach((listener) => listener())
  }
}

/** Finds people with the light model, for phones: about as fast as the camera there, where the large one manages 3 pictures a second. */
export const createLightPersonMask = (): WorkerPersonMask => new WorkerPersonMask('', lightWorkerCode, true)
