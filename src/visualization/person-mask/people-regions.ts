import * as THREE from 'three'

import { clipOutlinesUrl } from '../../config/video.config'
import { isPhone } from '../../utils/isPhone'
import { AUTO_MASK_SLOW_PER_S, AUTO_SLOW_FOR_MS, QUALITY_TIERS, QualityTier } from '../../config/quality.config'
import { cameraSource, CameraSource } from '../camera-source'
import { stepOpacity } from '../layers/fade'
import { loadTracker } from '../load-tracker'
import { perfProbe } from '../perf'
import { qualityController } from '../quality-controller'
import { CameraCapture, CameraPicture } from './camera-capture'
import { canFailureClear, MaskFailure } from './mask-error'
import { MaskRate } from './mask-rate'
import type { Mask, PersonShape } from './masks'
import { preloadLightModel } from './light-preload'
import { ModelPicker } from './model-picker'
import { MaskReading, ModelRate } from './model-rate'
import { FakeMaskModel } from './fake-mask-model'
import { PeopleFinder, PeopleTarget } from './people-finder'
import { SavedOutlines } from './saved-outlines'
import { createLightPersonMask, PeopleMaskModel, WorkerPersonMask } from './worker-person-mask'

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
  /** The frame the mask was made from, not mirrored. Whoever shows the camera or that clip shows this instead of its newest picture. */
  picture: THREE.Texture
  /** The clip that frame is from, or null for the camera, whose picture is drawn mirrored. */
  clip: HTMLVideoElement | null
  mask: THREE.Texture
  /** The values in `mask` (MaskedFrame.cells), for the distance from the people's outline. */
  cells: Mask
  /** Each person on their own (MaskedFrame.people), for whoever follows one of them. */
  people: readonly PersonShape[]
  /** How much the mask counts, from 0 (as if nobody were there) to 1. It fades as the first person comes in and the last one leaves. */
  strength: number
  /** When that frame came (a requestVideoFrameCallback time). */
  arrivedAt: number
  /** The people were found ahead of time, so every new frame of the clip shows at once instead of when its mask comes. */
  isSaved: boolean
}

/** What the Video layer shows, which is where people are looked for. */
export type PeopleSource =
  | { kind: 'camera' }
  /** `name` is the clip's entry in the config. `arrivedAt` is when its newest frame came, or null before the first one. With `isCameraNext` the camera is about to take over from it. */
  | { kind: 'clip'; video: HTMLVideoElement; name: string; arrivedAt: number | null; isCameraNext?: boolean }

export type PeopleSourceKind = PeopleSource['kind']

const CAMERA: PeopleSource = { kind: 'camera' }
const CAMERA_TARGETS: readonly PeopleTarget[] = [null]
const UNNAMED_CLIP: readonly PeopleTarget[] = ['']

const isCameraHold = ({ targets }: { targets: readonly PeopleTarget[] }): boolean => targets.includes(null)
// HTMLMediaElement.HAVE_CURRENT_DATA: the clip has a frame that can be copied. It has none for a moment while it seeks or changes file.
const HAVE_CURRENT_DATA = 2

export type RegionsPhase =
  /** No layer in use has a region. */
  | 'off'
  | 'downloading'
  /** The model, or the camera or clip, is starting. */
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
  /** While `failed`: it is the camera that failed, not the model, so it can be opened again at any time (retry). */
  isCameraFailure?: boolean
}

/** Asks for the regions to be made ready before any layer uses one (see PeopleRegions.hold). */
export type RegionsHold = {
  /** Resolves once a region would show (almost) at once, and also when it won't: the model or the camera failed, or the camera stays unanswered. */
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

type PeopleRegionsOptions = {
  mask?: PeopleMaskModel
  /** The people already found in the built-in clips. Without it the model looks at every clip. */
  saved?: SavedOutlines
  camera?: Pick<CameraSource, 'acquire' | 'getState' | 'retry'>
  now?: () => number
  /** Whether the viewer wants the light model where the large one would run, too. */
  prefersLight?: () => boolean
  /** The quality the viewer picked by hand, or null on Auto. Picking a higher one tries a large model that was too slow again at once. */
  pickedTier?: () => QualityTier | null
}

/**
 * Runs the people mask on what the Video layer shows, the live camera or a clip, while a layer uses a region, and only then. The built-in
 * clips have their people found ahead of time (SavedOutlines), so the model runs only for the camera and for a clip without them. The camera is
 * opened for the camera only, never for a clip. Once none does, no picture is looked at any more, and
 * the camera and then the model are let go shortly after. A preset that uses one starts it on load, like a click on a region button, whether or not the `peopleRegions` flag is on: the flag
 * only hides the buttons. The pipeline calls `step` once per drawn frame; the UI follows `subscribe`.
 */
export class PeopleRegions {
  private readonly mask: PeopleFinder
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
  // A region is drawn from a source now, where `isInUse` counts holds too.
  private isShowing = false
  // Whether the mask is made of the camera's picture, so its trouble is the regions' trouble.
  private looksAtCamera = false
  private hasCameraPicture = false
  // The clips looked at, to tell a mask made from one from the camera's.
  private readonly clips = new WeakMap<object, HTMLVideoElement>()
  private isRunning = false
  private keepTimers: ReturnType<typeof setTimeout>[] = []
  private hasRetried = false
  private readonly holds = new Set<{ targets: readonly PeopleTarget[]; settle: () => void }>()
  private readonly shownWaits = new Set<{ unusedMs: number; settle: (isShown: boolean) => void }>()
  private cameraWaitMs = 0
  private readonly prefersLight: () => boolean
  private readonly pickedTier: () => QualityTier | null
  private lastPicked: QualityTier | null = null
  // Ends the load that a trial of the large model counts as, so Auto does not take its hitches for a heavy scene.
  private endTrialLoad: (() => void) | null = null
  // How long the large model has been too slow, without a break.
  private slowMs = 0
  private wasLight = false
  // Kept while the camera is only being retried, so the failure does not blink away every couple of seconds.
  private cameraError: string | null = null

  constructor({ mask = new WorkerPersonMask(), saved, camera = cameraSource, now = () => performance.now(), prefersLight = () => false, pickedTier = () => null }: PeopleRegionsOptions = {}) {
    this.mask = new PeopleFinder(mask, saved)
    this.camera = camera
    this.capture = new CameraCapture(camera)
    this.now = now
    this.prefersLight = prefersLight
    this.pickedTier = pickedTier
    this.picture.generateMipmaps = false
  }

  /** The viewer asked for a region: tries the model or the camera again if it failed. */
  retry = (): void => {
    if (!this.isRunning) return
    this.cameraError = null
    if (this.mask.getState().status === 'failed') {
      this.hasRetried = true
      this.mask.retry()
    }
    if (this.camera.getState().status === 'error') this.camera.retry()
  }

  /**
   * Starts the model, and the camera when the look shows it, while no layer uses a region yet, and keeps them ready until it is released: for
   * a look that should only show once its regions do (a preset that is about to load, the loading screen). What is on screen meanwhile stays
   * as it is. A clip is not there to look at before its look is, so for one only the model, or the outlines saved for these `clips`, is
   * waited for.
   */
  hold = (kind: PeopleSourceKind, clips: readonly string[] = []): RegionsHold => {
    let settle: () => void = () => undefined
    const ready = new Promise<void>((resolve) => {
      settle = resolve
    })
    // Any clip will do for the model, so an unnamed one stands for it.
    const held = { targets: kind === 'camera' ? CAMERA_TARGETS : clips.length > 0 ? clips : UNNAMED_CLIP, settle }
    this.holds.add(held)
    return {
      ready,
      release: () => {
        this.holds.delete(held)
        settle()
      },
    }
  }

  /**
   * For an effect or a region that was just switched on: resolves with true once it shows, and with false when it won't, since the model or
   * the camera failed, the camera's prompt stays unanswered or the look finds nobody to look for.
   */
  whenShown = (): Promise<boolean> => new Promise((settle) => {
    this.shownWaits.add({ unusedMs: 0, settle })
  })

  /** Downloads the model in the background, so the first region has only to start it. No camera and no GPU work. */
  preload = (): void => this.mask.preload()

  /** Lets regions start with no network for a viewer who downloaded the model before. Nothing is requested for anyone else. */
  prepareOffline = async (): Promise<void> => {
    if (await this.mask.prepareOffline()) return
    window.addEventListener('online', () => void this.prepareOffline(), { once: true })
  }

  getState = (): RegionsState => this.state

  /** Whether the first mask is still to come, so a region would draw as Everywhere until then. Not once the camera's prompt has gone unanswered for long. */
  isStarting = (): boolean => this.isShowing && (this.state.phase === 'downloading' || this.state.phase === 'starting') && this.cameraWaitMs < CAMERA_WAIT_MS

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Masks a second lately, or null while there is nothing to count. */
  getMaskRate = (): number | null => (this.view ? this.rate.get() : null)

  /** Whether the light model finds the people now. */
  isLight = (): boolean => this.mask.isLight()

  /**
   * Masks a second the model can make, for Auto quality. Regions that failed are not in use, and saved outlines cost no model. A slow model
   * with a lighter one to go to is not Auto's to solve: it holds the tier until the lighter one runs.
   */
  getModelRate = (): MaskReading => {
    if (!this.isInUse || !this.isRunning || this.state.phase === 'failed' || this.mask.isSaved()) return null
    const rate = this.view ? this.modelRate.get() : null
    if (rate === null || this.mask.isSwitching() || (rate < AUTO_MASK_SLOW_PER_S && this.mask.canLighten())) return 'unknown'
    return rate
  }

  /**
   * What to draw this frame with, or null for the Video layer's own picture and every region as Everywhere. Called at the start of each drawn
   * frame, so the picture and its mask change together. `upload` puts a texture on the GPU at once, since its frame is closed soon after.
   * With no `source` there is nobody to find, so a region is not in use.
   */
  step = (isInUse: boolean, deltaTime: number, upload: (texture: THREE.Texture) => void, source: PeopleSource | null): PeopleView | null => {
    const holdsCamera = [...this.holds].some(isCameraHold)
    const shown = isInUse ? source : null
    this.isShowing = shown !== null
    this.isInUse = this.isShowing || this.holds.size > 0
    if (this.isInUse) this.run(shown ?? (holdsCamera ? CAMERA : null), holdsCamera, deltaTime, upload)
    else this.rest(deltaTime)
    const isReady = this.mask.getState(holdsCamera ? null : undefined).status === 'ready'
    const isWaiting = this.isInUse && isReady && (!this.view || (holdsCamera && !this.hasCameraPicture))
    this.cameraWaitMs = isWaiting ? this.cameraWaitMs + Math.min(deltaTime, GAP_MAX_MS) : 0
    this.trackTrial()
    this.publish()
    this.settleHolds()
    this.settleShownWaits(deltaTime)
    return this.isShowing ? this.view : null
  }

  private settleShownWaits = (deltaTime: number): void => {
    const isShown = this.isShowing && this.view !== null
    const isOver = this.state.phase === 'failed' || this.cameraWaitMs >= CAMERA_WAIT_MS
    this.shownWaits.forEach((wait) => {
      // The look reaches this a frame or so after the click that changed it, so not being in use yet only counts once it lasts.
      wait.unusedMs = this.isShowing ? 0 : wait.unusedMs + Math.min(deltaTime, GAP_MAX_MS)
      if (!isShown && !isOver && wait.unusedMs < CAMERA_WAIT_MS) return
      this.shownWaits.delete(wait)
      wait.settle(isShown)
    })
  }

  private settleHolds = (): void => {
    const isOver = this.state.phase === 'failed' || this.cameraWaitMs >= CAMERA_WAIT_MS
    const isCameraDown = this.camera.getState().status === 'error'
    this.holds.forEach((hold) => {
      const states = hold.targets.map((target) => this.mask.getState(target).status)
      const isReady = states.every((status) => status === 'ready')
      const isCamera = isCameraHold(hold)
      const isKindReady = !isCamera
        ? isReady && (!this.isShowing || this.view !== null)
        // While the look on screen has a clip's mask, the camera only has to be there: the same model looks at it next.
        : this.view !== null && (this.looksAtCamera ? this.view.clip === null : isReady && this.hasCameraPicture)
      if (isOver || isKindReady || states.includes('failed') || (isCamera && isCameraDown)) hold.settle()
    })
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
    this.trackTrial()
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

  /** `source` is what to look at now. It is null while a clip is about to come, which is not there to look at yet. */
  private run = (source: PeopleSource | null, holdsCamera: boolean, deltaTime: number, upload: (texture: THREE.Texture) => void): void => {
    this.clearKeepTimers()
    this.isRunning = true
    this.mask.preferLight(this.prefersLight())
    this.followPick()
    const isCameraNext = source?.kind === 'clip' && source.isCameraNext === true
    const held = [...this.holds].flatMap(({ targets }) => targets)
    const shown = source ? [source.kind === 'clip' ? source.name : null] : []
    this.mask.want([...shown, ...held, ...(isCameraNext ? CAMERA_TARGETS : [])])
    this.mask.aim([...shown, ...held][0] ?? null)
    const needsCamera = source?.kind === 'camera' || holdsCamera || isCameraNext
    const state = this.mask.getState(needsCamera ? null : undefined)
    // The worker checks the GPU before it downloads, so a machine that cannot do this is not asked for its camera.
    this.looksAtCamera = source?.kind === 'camera'
    if (!this.looksAtCamera) this.cameraError = null
    if (state.status === 'failed' || !needsCamera) this.capture.stop()
    else if (state.status === 'ready' || (state.status === 'loading' && state.loaded > 0)) this.capture.start()
    const camera = this.capture.read(deltaTime)
    this.hasCameraPicture = camera !== null
    const arrivedAt = this.look(source, camera, deltaTime)
    const isNewPicture = arrivedAt !== null && arrivedAt !== this.seenArrival
    this.seenArrival = arrivedAt
    this.show(deltaTime, isNewPicture, upload)
  }

  /** Hands the source's newest picture to the model, and returns when it came, or null with none. */
  private look = (source: PeopleSource | null, camera: CameraPicture | null, deltaTime: number): number | null => {
    if (source?.kind === 'clip' && source.arrivedAt !== null && source.video.readyState >= HAVE_CURRENT_DATA) {
      this.clips.set(source.video, source.video)
      this.mask.update(source.video, deltaTime, source.arrivedAt)
      return source.arrivedAt
    }
    // A clip's first frame, or the camera's after a clip, is only moments away: the last mask stays, or every region would open up between them.
    const isCameraComing = this.looksAtCamera && !camera && (this.view?.clip ?? null) !== null && this.camera.getState().status !== 'error'
    if (!this.looksAtCamera || isCameraComing) {
      this.mask.idle(deltaTime)
      return null
    }
    this.mask.update(camera?.image ?? null, deltaTime, camera?.arrivedAt)
    return camera?.arrivedAt ?? null
  }

  private show = (deltaTime: number, isNewPicture: boolean, upload: (texture: THREE.Texture) => void): void => {
    const latest = this.mask.getLatest()
    if (!latest) return this.clearView()
    const { frame, takenFrom, mask, cells, people, hasPeople, arrivedAt } = latest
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
    this.judgeModel(deltaTime)
    if (deltaTime < GAP_MAX_MS) perfProbe.share('people.maskUnder100ms', age < FRESH_MS, deltaTime)
    const clip = this.clips.get(takenFrom) ?? null
    // The people of another clip or the camera are not these: they do not fade into each other (VideoLayer.stepOutline fades both with their pictures).
    const before = this.view?.clip === clip ? this.view.strength : target
    this.view = { picture: this.picture, arrivedAt, clip, mask, cells, people, isSaved: this.mask.isSaved(), strength: stepOpacity(before, target, deltaTime, FADE_MS) }
  }

  /** A higher quality picked by hand is a reason to try the large model again. Auto's own steps are not: the try could undo the step. */
  private followPick = (): void => {
    const picked = this.pickedTier()
    const isHigher = picked !== null && this.lastPicked !== null && QUALITY_TIERS.indexOf(picked) > QUALITY_TIERS.indexOf(this.lastPicked)
    this.lastPicked = picked
    if (isHigher) this.mask.tryFull()
  }

  private trackTrial = (): void => {
    const isTrying = this.mask.isTrying()
    if (isTrying) this.endTrialLoad ??= loadTracker.begin('people model')
    if (isTrying || !this.endTrialLoad) return
    this.endTrialLoad()
    this.endTrialLoad = null
  }

  /** Goes to the light model once the large one has been too slow for a while. What is loading slows it too, but only for a moment. */
  private judgeModel = (deltaTime: number): void => {
    if (this.mask.isLight() !== this.wasLight) {
      this.wasLight = this.mask.isLight()
      // The other model's masks say nothing about this one.
      this.modelRate.reset()
    }
    const rate = this.modelRate.get()
    const isSlow = rate !== null && rate < AUTO_MASK_SLOW_PER_S && !this.mask.isSaved() && this.mask.canLighten() && !loadTracker.isBusy()
    this.slowMs = isSlow ? this.slowMs + Math.min(deltaTime, GAP_MAX_MS) : 0
    if (this.slowMs < AUTO_SLOW_FOR_MS) return
    this.slowMs = 0
    this.mask.lighten()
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
    const { phase, percent, message, usesCamera, canRetry, isCameraFailure } = this.state
    if (next.phase === phase && next.percent === percent && next.message === message && next.usesCamera === usesCamera && next.canRetry === canRetry && next.isCameraFailure === isCameraFailure) return
    this.state = next
    this.listeners.forEach((listener) => listener())
  }

  private describe = (): RegionsState => {
    const camera = this.camera.getState()
    const usesCamera = this.capture.isOpen() && camera.status === 'live'
    if (!this.isInUse) return { ...OFF, usesCamera }
    const mask = this.mask.getState()
    if (mask.status === 'failed') {
      const canRetry = !this.hasRetried && canFailureClear(mask.reason)
      return { ...OFF, phase: 'failed', message: FAILURES[mask.reason] ?? 'The people model stopped working', canRetry }
    }
    if (camera.status === 'live') this.cameraError = null
    else if (this.looksAtCamera && this.capture.isOpen() && camera.status === 'error') this.cameraError = camera.error ?? 'Camera unavailable'
    if (this.cameraError) return { ...OFF, phase: 'failed', message: this.cameraError, isCameraFailure: true }
    if (mask.status === 'loading' && mask.loaded < mask.total) {
      return { ...OFF, phase: 'downloading', percent: Math.floor((mask.loaded / mask.total) * 100), usesCamera }
    }
    return { ...OFF, phase: this.view ? 'on' : 'starting', usesCamera }
  }
}

const FAKE_MASK_PARAM = 'fakeMask'
const PEOPLE_MODEL_PARAM = 'people'
const FAKE_LOAD_MS = 6000

/**
 * `?fakeMask=1` in the address puts a made-up outline in the model's place (FakeMaskModel), for the bench scripts and for a machine that
 * cannot run the model. `?fakeMask=slow` also pretends to download it first. Null without it.
 */
const addressSetting = (name: string): string | null => {
  try {
    return typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get(name)
  } catch {
    return null
  }
}

const fakeMask = addressSetting(FAKE_MASK_PARAM)

const wantedModel = addressSetting(PEOPLE_MODEL_PARAM)

/**
 * Phones get the light model, which keeps up with their camera. Anything else has it until the large one is there, and goes back to it
 * where that cannot run or is too slow, or on Saver. `?people=light` and `?people=full` in the address keep to one, to compare them or for a show.
 */
const createModel = (): PeopleMaskModel => {
  if (fakeMask !== null) return new FakeMaskModel(fakeMask === 'slow' ? FAKE_LOAD_MS : 0)
  if (wantedModel === 'full') return new WorkerPersonMask()
  if (wantedModel === 'light' || isPhone()) return createLightPersonMask()
  return new ModelPicker(new WorkerPersonMask(), createLightPersonMask(), preloadLightModel)
}

/** Whether a people model can run here at all. The light one only needs to pass camera frames to a worker, and the large one WebGPU. */
export const canRunPeopleModel = (): boolean => {
  if (fakeMask !== null) return true
  if (typeof navigator === 'undefined') return false
  return wantedModel === 'full' ? 'gpu' in navigator : typeof VideoFrame !== 'undefined' && typeof OffscreenCanvas !== 'undefined'
}

/** `canRunPeopleModel`, or these are clips with their people already found, which any machine can play. */
export const canShowPeople = (clips: readonly string[]): boolean =>
  canRunPeopleModel() || (clips.length > 0 && clips.every((clip) => clipOutlinesUrl(clip) !== null))

/** The page's one set of regions, shared by the pipeline and the UI (the pop-out window included). */
export const peopleRegions = new PeopleRegions({
  mask: createModel(),
  ...(fakeMask === null && { saved: new SavedOutlines(clipOutlinesUrl) }),
  prefersLight: () => qualityController.getSetting() === 'saver',
  pickedTier: () => {
    const setting = qualityController.getSetting()
    return setting === 'auto' ? null : setting
  },
})

/** Whether people can be found in these clips or the camera: neither the model, where it is needed, nor the camera has failed. */
export const canFindPeople = (clips: readonly string[]): boolean => canShowPeople(clips) && peopleRegions.getState().phase !== 'failed'
