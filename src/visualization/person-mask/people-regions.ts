import * as THREE from 'three'

import { cameraSource, CameraSource } from '../camera-source'
import { stepOpacity } from '../layers/fade'
import { perfProbe } from '../perf'
import { CameraCapture } from './camera-capture'
import type { MaskFailure } from './mask-error'
import { MaskRate } from './mask-rate'
import { MaskReading, ModelRate } from './model-rate'
import { WorkerPersonMask } from './worker-person-mask'

const FADE_MS = 400
const FRESH_MS = 100
// A longer gap between two drawn frames is a hidden tab, which says nothing about how old masks get.
const GAP_MAX_MS = 250
// Once no layer uses a region, how long the camera and the model stay ready, so a region clicked off and on again shows at once. Starting
// the model over takes seconds.
export const CAMERA_KEEP_MS = 10_000
export const MODEL_KEEP_MS = 60_000
// With the model ready, how long a hold waits for the camera (its prompt may go unanswered) before it stops waiting.
export const CAMERA_WAIT_MS = 20_000

/** What a frame with regions is drawn with. The camera picture and the mask belong together, so they are used together or not at all. */
export type PeopleView = {
  /** The camera frame the mask was made from, not mirrored. Whoever shows the camera shows this instead of the live picture. */
  picture: THREE.Texture
  mask: THREE.Texture
  /** How much the mask counts, from 0 (as if nobody were there) to 1. It fades as the first person comes in and the last one leaves. */
  strength: number
}

export type RegionsPhase =
  /** No layer in use has a region. */
  | 'off'
  | 'downloading'
  /** The model or the camera is starting. */
  | 'starting'
  | 'on'
  | 'failed'

export type RegionsState = {
  phase: RegionsPhase
  /** How much of the model is downloaded, 0 to 100. */
  percent: number
  /** What went wrong, while `failed`. */
  message: string | null
  /** The camera is on for the regions, whether or not its picture shows. For a short while after they are off, too. */
  usesCamera: boolean
  /** While `failed`: a click may fix it, and has not been tried since the last mask. */
  canRetry?: boolean
}

/** Asks for the regions to be made ready before any layer uses one (see PeopleRegions.hold). */
export type RegionsHold = {
  /** Resolves once a region would show at once, and also when it won't: the model or the camera failed, or the camera stays unanswered. */
  ready: Promise<void>
  release: () => void
}

const OFF: RegionsState = { phase: 'off', percent: 0, message: null, usesCamera: false }

const NO_GPU = 'This browser or graphics card cannot run the people model'
const FAILURES: Partial<Record<MaskFailure, string>> = {
  'no-webgpu': NO_GPU,
  'no-adapter': NO_GPU,
  'no-shader-f16': NO_GPU,
  'no-address': 'The people model is not set up on this site',
  download: 'The people model did not download',
}
// The others come from this GPU or this build, so they fail the same way every time.
const RETRYABLE = new Set<MaskFailure>(['download', 'model', 'device-lost', 'worker', 'timeout'])

type PeopleRegionsOptions = {
  mask?: WorkerPersonMask
  camera?: Pick<CameraSource, 'acquire' | 'getState' | 'retry'>
  now?: () => number
}

/**
 * Runs the people mask on the live camera while a layer uses a region, and only then. Once none does, no picture is looked at any more, and
 * the camera and then the model are let go shortly after. A preset that uses one starts it on load, like a click on a region button, whether or not the `peopleRegions` flag is on: the flag
 * only hides the buttons. The pipeline calls `step` once per drawn frame; the UI follows `subscribe`.
 */
export class PeopleRegions {
  private readonly mask: WorkerPersonMask
  private readonly camera: Pick<CameraSource, 'acquire' | 'getState' | 'retry'>
  private readonly capture: CameraCapture
  private readonly now: () => number
  private readonly listeners = new Set<() => void>()
  private readonly rate = new MaskRate()
  private readonly modelRate = new ModelRate()
  private readonly picture = new THREE.VideoFrameTexture()
  private state = OFF
  private view: PeopleView | null = null
  private shownFrame: VideoFrame | null = null
  private seenArrival: number | null = null
  private isInUse = false
  private isRunning = false
  private keepTimers: ReturnType<typeof setTimeout>[] = []
  private hasRetried = false
  // One per hold: ends its wait.
  private readonly holds = new Set<() => void>()
  private cameraWaitMs = 0
  // Kept while the camera is only being retried, so the failure does not blink away every couple of seconds.
  private cameraError: string | null = null

  constructor({ mask = new WorkerPersonMask(), camera = cameraSource, now = () => performance.now() }: PeopleRegionsOptions = {}) {
    this.mask = mask
    this.camera = camera
    this.capture = new CameraCapture(camera)
    this.now = now
    this.picture.generateMipmaps = false
  }

  /** The viewer asked for a region: tries the model or the camera again if it failed. */
  retry = (): void => {
    if (!this.isRunning) return
    this.cameraError = null
    if (this.mask.getState().status === 'failed') {
      this.hasRetried = true
      this.mask.start()
    }
    if (this.camera.getState().status === 'error') this.camera.retry()
  }

  /**
   * Starts the model and the camera while no layer uses a region yet, and keeps them ready until it is released: for a look that should only
   * show once its regions do (a preset that is about to load, the loading screen). What is on screen meanwhile stays as it is.
   */
  hold = (): RegionsHold => {
    let settle: () => void = () => undefined
    const ready = new Promise<void>((resolve) => {
      settle = resolve
    })
    this.holds.add(settle)
    return {
      ready,
      release: () => {
        this.holds.delete(settle)
        settle()
      },
    }
  }

  /** Downloads the model in the background, so the first region has only to start it. No camera, and nothing on a GPU that cannot run it. */
  preload = (): void => this.mask.preload()

  /** Lets regions start with no network for a viewer who downloaded the model before. Nothing is requested for anyone else. */
  prepareOffline = async (): Promise<void> => {
    if (await this.mask.prepareOffline()) return
    window.addEventListener('online', () => void this.prepareOffline(), { once: true })
  }

  getState = (): RegionsState => this.state

  /** Whether the first mask is still to come, so a region would draw as Everywhere until then. Not once the camera's prompt has gone unanswered for long. */
  isStarting = (): boolean => (this.state.phase === 'downloading' || this.state.phase === 'starting') && this.cameraWaitMs < CAMERA_WAIT_MS

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Masks a second lately, or null while there is nothing to count. */
  getMaskRate = (): number | null => (this.view ? this.rate.get() : null)

  /** Masks a second the model can make, for Auto quality. Regions that failed are not in use. */
  getModelRate = (): MaskReading => {
    if (!this.isInUse || !this.isRunning || this.state.phase === 'failed') return null
    return (this.view ? this.modelRate.get() : null) ?? 'unknown'
  }

  /**
   * What to draw this frame with, or null for the live camera and every region as Everywhere. Called at the start of each drawn frame, so
   * the picture and its mask change together. `upload` puts a texture on the GPU at once, since its camera frame is closed soon after.
   */
  step = (isInUse: boolean, deltaTime: number, upload: (texture: THREE.Texture) => void): PeopleView | null => {
    this.isInUse = isInUse || this.holds.size > 0
    if (this.isInUse) this.run(deltaTime, upload)
    else this.rest(deltaTime)
    this.cameraWaitMs = this.isInUse && !this.view && this.mask.getState().status === 'ready' ? this.cameraWaitMs + Math.min(deltaTime, GAP_MAX_MS) : 0
    this.publish()
    const { phase } = this.state
    if (phase === 'on' || phase === 'failed' || this.cameraWaitMs >= CAMERA_WAIT_MS) this.holds.forEach((settle) => settle())
    return isInUse ? this.view : null
  }

  /** Lets go of the camera and the model. */
  stop = (): void => {
    this.clearKeepTimers()
    if (!this.isRunning) return
    this.isRunning = false
    this.hasRetried = false
    this.cameraError = null
    this.capture.stop()
    this.mask.stop()
    this.clearView()
  }

  /** No region is in use: nothing is drawn or looked at, and what runs stays ready for a while. What failed is let go at once. */
  private rest = (deltaTime: number): void => {
    if (!this.isRunning) return
    if (this.mask.getState().status === 'failed' || this.cameraError) return this.stop()
    // Drops the mask on show too, so the next one is never drawn with an old picture first.
    this.mask.update(null, deltaTime)
    this.clearView()
    if (this.keepTimers.length > 0) return
    // Timers, because a hidden tab draws no frames and would keep the camera on.
    this.keepTimers = [
      setTimeout(() => {
        this.capture.stop()
        this.publish()
      }, CAMERA_KEEP_MS),
      setTimeout(this.stop, MODEL_KEEP_MS),
    ]
  }

  private clearKeepTimers = (): void => {
    this.keepTimers.forEach((timer) => clearTimeout(timer))
    this.keepTimers = []
  }

  private run = (deltaTime: number, upload: (texture: THREE.Texture) => void): void => {
    this.clearKeepTimers()
    if (!this.isRunning) this.mask.start()
    this.isRunning = true
    const state = this.mask.getState()
    // The worker checks the GPU before it downloads, so a machine that cannot do this is not asked for its camera.
    if (state.status === 'failed') this.capture.stop()
    else if (state.status === 'ready' || (state.status === 'loading' && state.loaded > 0)) this.capture.start()
    const camera = this.capture.read(deltaTime)
    this.mask.update(camera?.image ?? null, deltaTime, camera?.arrivedAt)
    const isNewPicture = camera !== null && camera.arrivedAt !== this.seenArrival
    this.seenArrival = camera?.arrivedAt ?? null
    this.show(deltaTime, isNewPicture, upload)
  }

  private show = (deltaTime: number, isNewPicture: boolean, upload: (texture: THREE.Texture) => void): void => {
    const latest = this.mask.getLatest()
    if (!latest) return this.clearView()
    const { frame, mask, hasPeople, arrivedAt } = latest
    this.hasRetried = false
    const target = hasPeople ? 1 : 0
    const isNew = frame !== this.shownFrame
    const age = this.now() - arrivedAt
    if (isNew) {
      this.shownFrame = frame
      this.picture.setFrame(frame)
      upload(this.picture)
      perfProbe.count('people.masks')
      perfProbe.record('people.lag', age)
    }
    this.rate.step(deltaTime, isNew)
    this.modelRate.step(deltaTime, isNewPicture, isNew)
    if (deltaTime < GAP_MAX_MS) perfProbe.share('people.maskUnder100ms', age < FRESH_MS, deltaTime)
    this.view = { picture: this.picture, mask, strength: this.view ? stepOpacity(this.view.strength, target, deltaTime, FADE_MS) : target }
  }

  private clearView = (): void => {
    if (!this.view) return
    this.view = null
    this.shownFrame = null
    this.rate.reset()
    this.modelRate.reset()
    this.picture.dispose()
  }

  private publish = (): void => {
    const next = this.describe()
    const { phase, percent, message, usesCamera, canRetry } = this.state
    if (next.phase === phase && next.percent === percent && next.message === message && next.usesCamera === usesCamera && next.canRetry === canRetry) return
    this.state = next
    this.listeners.forEach((listener) => listener())
  }

  private describe = (): RegionsState => {
    const camera = this.camera.getState()
    const usesCamera = this.capture.isOpen() && camera.status === 'live'
    if (!this.isInUse) return { ...OFF, usesCamera }
    const mask = this.mask.getState()
    if (mask.status === 'failed') {
      const canRetry = !this.hasRetried && RETRYABLE.has(mask.reason)
      return { ...OFF, phase: 'failed', message: FAILURES[mask.reason] ?? 'The people model stopped working', canRetry }
    }
    if (camera.status === 'live') this.cameraError = null
    else if (this.capture.isOpen() && camera.status === 'error') this.cameraError = camera.error ?? 'Camera unavailable'
    if (this.cameraError) return { ...OFF, phase: 'failed', message: this.cameraError }
    if (mask.status === 'loading' && mask.loaded < mask.total) {
      return { ...OFF, phase: 'downloading', percent: Math.floor((mask.loaded / mask.total) * 100), usesCamera }
    }
    return { ...OFF, phase: this.view ? 'on' : 'starting', usesCamera }
  }
}

/** The page's one set of regions, shared by the pipeline and the UI (the pop-out window included). */
export const peopleRegions = new PeopleRegions()
