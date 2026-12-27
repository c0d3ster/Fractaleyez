import type { CameraFrame, MaskedFrame } from './person-mask-source'
import type { PeopleMaskModel, PersonMaskState } from './worker-person-mask'

/**
 * The large model, with the light one to go to: for good (until the page is loaded again) once the large one fails or is too slow
 * (`lighten`), and for as long as it is preferred (`preferLight`, the Saver quality). The one in use goes on until the other has an outline
 * of its own, so nothing on screen shows the change. A light model that fails leaves the large one in use.
 */
export class ModelPicker implements PeopleMaskModel {
  private active: PeopleMaskModel
  // Started, but still without an outline.
  private next: PeopleMaskModel | null = null
  private isStarted = false
  private isLightForGood = false
  private isLightPreferred = false
  private hasLightFailed = false

  constructor(private readonly full: PeopleMaskModel, private readonly light: PeopleMaskModel) {
    this.active = full
  }

  start = (): void => {
    if (!this.isStarted) this.active = this.wanted()
    this.isStarted = true
    this.active.start()
  }

  stop = (): void => {
    this.isStarted = false
    this.next = null
    this.full.stop()
    this.light.stop()
  }

  getState = (): PersonMaskState => {
    this.follow()
    return this.active.getState()
  }

  update = (frame: CameraFrame | null, deltaTime: number, arrivedAt?: number): void => {
    this.follow()
    this.active.update(frame, deltaTime, arrivedAt)
    this.next?.update(frame, deltaTime, arrivedAt)
  }

  idle = (deltaTime: number): void => {
    this.follow()
    this.active.idle(deltaTime)
    this.next?.idle(deltaTime)
  }

  getLatest = (): MaskedFrame<VideoFrame> | null => {
    this.follow()
    return this.active.getLatest()
  }

  preload = (): void => {
    if (!this.wantsLight()) this.full.preload()
  }

  prepareOffline = (): Promise<boolean> => this.full.prepareOffline()

  /** The large model is too slow here. */
  lighten = (): void => {
    this.isLightForGood = true
    this.follow()
  }

  preferLight = (isPreferred: boolean): void => {
    this.isLightPreferred = isPreferred
  }

  /** The large model is in use, and `lighten` would do something. */
  canLighten = (): boolean => this.active === this.full && !this.next && !this.wantsLight() && !this.hasLightFailed

  isSwitching = (): boolean => this.next !== null

  isLight = (): boolean => this.active === this.light

  private wantsLight = (): boolean => (this.isLightForGood || this.isLightPreferred) && !this.hasLightFailed

  private wanted = (): PeopleMaskModel => (this.wantsLight() ? this.light : this.full)

  /** Goes to the model that is wanted, a step at a time: starts it, then changes over once it has an outline. */
  private follow = (): void => {
    if (!this.isStarted) return
    if (this.active === this.full && this.full.getState().status === 'failed' && !this.hasLightFailed) return this.leaveFull()
    if (this.next?.getState().status === 'failed') {
      if (this.next === this.light) this.hasLightFailed = true
      // The large one failed on the way back, so the light one stays.
      else this.isLightForGood = true
      this.next.stop()
      this.next = null
      return
    }
    const wanted = this.wanted()
    if (this.next && (this.next !== wanted || this.next.getLatest())) this.change()
    else if (!this.next && wanted !== this.active && this.active.getState().status !== 'failed') {
      this.next = wanted
      wanted.start()
    }
  }

  /** Ends a change: on to `next` when it is wanted, or back when no longer. */
  private change = (): void => {
    const { next } = this
    if (!next) return
    const isWanted = next === this.wanted()
    const left = isWanted ? this.active : next
    if (isWanted) this.active = next
    this.next = null
    left.stop()
  }

  /** The large model cannot run, so there is nothing to wait for. */
  private leaveFull = (): void => {
    this.isLightForGood = true
    this.active = this.light
    if (!this.next) this.light.start()
    this.next = null
  }
}
