import type { CameraFrame, MaskedFrame } from './person-mask-source'
import type { PeopleMaskModel, PersonMaskState } from './worker-person-mask'

type FullModel = PeopleMaskModel & {
  /** Whether its files are here already, so starting it downloads nothing. */
  isDownloaded: () => Promise<boolean>
}

/**
 * Two models that find people. The light one is quick to download and start, so it finds them until the large one, which is better at it, has
 * an outline of its own. It takes over again for good (until the page is loaded again) once the large one fails or is too slow (`lighten`),
 * and for as long as it is preferred (`preferLight`, the Saver quality). The one in use goes on until the other has an outline, so there is
 * never a gap. A light model that fails leaves everything to the large one.
 */
export class ModelPicker implements PeopleMaskModel {
  private active: PeopleMaskModel
  // Started, but still without an outline to take over with.
  private next: PeopleMaskModel | null = null
  private isStarted = false
  private isTooSlow = false
  private isLightPreferred = false
  private hasLightFailed = false
  private hasFullFailed = false
  private isFullDownloaded = false

  /** `preloadLight` downloads the light model's files for later, and resolves when that has ended, well or not. */
  constructor(private readonly full: FullModel, private readonly light: PeopleMaskModel, private readonly preloadLight: () => Promise<void> = async () => undefined) {
    this.active = light
  }

  start = (): void => {
    if (!this.isStarted) {
      this.isStarted = true
      this.active = this.hasLightFailed ? this.full : this.light
      void this.checkDownloaded()
    }
    this.active.start()
  }

  stop = (): void => {
    this.isStarted = false
    this.next = null
    this.full.stop()
    this.light.stop()
  }

  /** Ready as soon as either is, since whichever has an outline first is shown. */
  getState = (): PersonMaskState => {
    this.follow()
    const state = this.active.getState()
    const next = this.next?.getState()
    return state.status === 'loading' && next?.status === 'ready' ? next : state
  }

  update = (frame: CameraFrame | null, deltaTime: number, arrivedAt?: number): void => {
    this.follow()
    // The next one has an outline, but of an older picture than the one on show: that one waits, or the picture would step back.
    if (frame && this.next?.getLatest() && this.active.getLatest()) this.active.idle(deltaTime)
    else this.active.update(frame, deltaTime, arrivedAt)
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

  /** The light model's files first, which are few, unless the large one is here already. Once started, both see to their own. */
  preload = (): void => {
    if (!this.isStarted) void this.preloadBoth()
  }

  prepareOffline = (): Promise<boolean> => this.full.prepareOffline()

  /** The large model is too slow here. */
  lighten = (): void => {
    this.isTooSlow = true
    this.follow()
  }

  preferLight = (isPreferred: boolean): void => {
    this.isLightPreferred = isPreferred
  }

  /** The large model is in use, and `lighten` would do something. */
  canLighten = (): boolean => this.active === this.full && !this.next && !this.wantsLight() && !this.hasLightFailed

  /** The light model is about to take over from the large one. */
  isSwitching = (): boolean => this.next === this.light

  isLight = (): boolean => this.active === this.light

  private checkDownloaded = async (): Promise<void> => {
    this.isFullDownloaded = await this.full.isDownloaded()
  }

  private preloadBoth = async (): Promise<void> => {
    await this.checkDownloaded()
    if (!this.isFullDownloaded) await this.preloadLight()
    if (!this.isStarted && !this.wantsLight()) this.full.preload()
  }

  private wantsLight = (): boolean => (this.isTooSlow || this.isLightPreferred || this.hasFullFailed) && !this.hasLightFailed

  private wanted = (): PeopleMaskModel => (this.wantsLight() ? this.light : this.full)

  /** The large download would slow the light one down, so it waits for it, unless there is nothing to download. */
  private canStart = (model: PeopleMaskModel): boolean => model === this.light || this.isFullDownloaded || this.light.getState().status === 'ready'

  /** Goes to the model that is wanted, a step at a time: starts it, then changes over once it has an outline. */
  private follow = (): void => {
    if (!this.isStarted) return
    if (this.active.getState().status === 'failed') return this.leaveFailed()
    if (this.next?.getState().status === 'failed') {
      this.markFailed(this.next)
      this.next.stop()
      this.next = null
      return
    }
    const wanted = this.wanted()
    if (this.next && this.next !== wanted) {
      this.next.stop()
      this.next = null
    } else if (this.next && this.canTakeOver(this.next)) {
      const left = this.active
      this.active = this.next
      this.next = null
      left.stop()
    } else if (!this.next && wanted !== this.active && this.canStart(wanted)) {
      this.next = wanted
      wanted.start()
    }
  }

  private canTakeOver = (next: PeopleMaskModel): boolean => {
    const latest = next.getLatest()
    const shown = this.active.getLatest()
    return latest !== null && (!shown || latest.arrivedAt >= shown.arrivedAt)
  }

  private markFailed = (model: PeopleMaskModel): void => {
    if (model === this.light) this.hasLightFailed = true
    else this.hasFullFailed = true
  }

  /** The model in use has failed: on to the other one, unless that has failed too. */
  private leaveFailed = (): void => {
    const other = this.active === this.light ? this.full : this.light
    if (other === this.light ? this.hasLightFailed : this.hasFullFailed) return
    this.markFailed(this.active)
    this.active = other
    if (this.next !== other) other.start()
    this.next = null
  }
}
