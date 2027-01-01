import type { SavedOutlines } from './saved-outlines'
import type { MaskedFrame } from './person-mask-source'
import type { PeopleMaskModel, PersonMaskState } from './worker-person-mask'

/** Where people are looked for: the clip of this name, or null for the camera. */
export type PeopleTarget = string | null

/**
 * Finds people with what suits the picture: a clip that has its outlines saved plays those, and anything else goes to the model, which is
 * started only then. Going from one to the other, the last outline stays until there is a new one.
 */
export class PeopleFinder {
  private target: PeopleTarget = null
  private isModelStarted = false

  constructor(private readonly model: PeopleMaskModel, private readonly saved: SavedOutlines | null = null) {}

  /** Starts the model or a download for each of these, unless that was done. */
  want = (targets: readonly PeopleTarget[]): void => targets.forEach((target) => {
    if (this.savedFor(target)) return target !== null && this.saved?.prepare(target)
    if (this.isModelStarted) return
    this.isModelStarted = true
    this.model.start()
  })

  /** What `getState` and `update` are about from now on. */
  aim = (target: PeopleTarget): void => {
    this.target = target
  }

  /** The state of what finds people in the picture aimed at, or in another. */
  getState = (target: PeopleTarget = this.target): PersonMaskState => {
    if (target === null || !this.savedFor(target)) return this.model.getState()
    return this.saved?.getState(target) === 'ready' ? { status: 'ready' } : { status: 'loading', loaded: 0, total: 0 }
  }

  /** Whether the picture aimed at has its outlines saved, so the model has no part in it. */
  isSaved = (): boolean => this.savedFor(this.target)

  /** Tries a model that failed again. */
  retry = (): void => this.model.start()

  update = (frame: HTMLVideoElement | null, deltaTime: number, arrivedAt?: number): void => {
    if (frame && this.target !== null && this.savedFor(this.target)) {
      this.saved?.update(this.target, frame, arrivedAt ?? performance.now())
      // The model lets go of its last picture once this one has an outline.
      if (this.saved?.getLatest()) this.model.update(null, deltaTime)
      else this.model.idle(deltaTime)
      return
    }
    this.model.update(frame, deltaTime, arrivedAt)
    if (!frame || this.model.getLatest() || this.hasFailed()) this.saved?.clear()
  }

  idle = (deltaTime: number): void => {
    this.model.idle(deltaTime)
    if (this.hasFailed()) this.saved?.clear()
  }

  getLatest = (): MaskedFrame<VideoFrame> | null => {
    const [first, second] = this.isSaved() ? [this.saved, this.model] : [this.model, this.saved]
    return first?.getLatest() ?? second?.getLatest() ?? null
  }

  stop = (): void => {
    this.isModelStarted = false
    this.model.stop()
    this.saved?.stop()
  }

  preload = (): void => this.model.preload()

  /** Goes to a lighter model, where there is one. */
  lighten = (): void => this.model.lighten?.()

  canLighten = (): boolean => this.model.canLighten?.() ?? false

  preferLight = (isPreferred: boolean): void => this.model.preferLight?.(isPreferred)

  isSwitching = (): boolean => this.model.isSwitching?.() ?? false

  /** Tries a large model that was too slow or failed again now, instead of after its wait. */
  tryFull = (): void => this.model.tryFull?.()

  isTrying = (): boolean => this.model.isTrying?.() ?? false

  isLight = (): boolean => this.model.isLight?.() ?? false

  prepareOffline = (): Promise<boolean> => this.model.prepareOffline()

  /** Nothing is coming to take the last outline's place. */
  private hasFailed = (): boolean => !this.isSaved() && this.model.getState().status === 'failed'

  private savedFor = (target: PeopleTarget): boolean => target !== null && (this.saved?.has(target) ?? false)
}
