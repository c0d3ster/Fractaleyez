import { AUTO_MASK_SLOW_PER_S, PEOPLE_RETRY_BASE_MS, PEOPLE_RETRY_HOLD_MS, PEOPLE_RETRY_MAX_MS, PEOPLE_TRIAL_MS } from '../../config/quality.config'
import { canFailureClear } from './mask-error'
import { ModelRate } from './model-rate'
import type { CameraFrame, MaskedFrame } from './person-mask-source'
import type { PeopleMaskModel, PersonMaskState } from './worker-person-mask'

// Time is counted per drawn frame, at most this much each, so a hidden tab does not use up a wait.
const MAX_STEP_MS = 250

type FullModel = PeopleMaskModel & {
  /** Whether its files are here already, so starting it downloads nothing. */
  isDownloaded: () => Promise<boolean>
}

/**
 * Two models that find people. The light one is quick to download and start, so it finds them until the large one, which is better at it, has
 * an outline of its own. It takes over again once the large one fails or is too slow (`lighten`), and for as long as it is preferred
 * (`preferLight`, the Saver quality). The one in use goes on until the other has an outline, so there is never a gap. A light model that
 * fails leaves everything to the large one.
 *
 * A large model that was too slow, or failed in a way that can clear, is tried again after a wait (`PEOPLE_RETRY_BASE_MS`), or at once when
 * asked (`tryFull`). One that was too slow runs out of sight first, beside the light one, and takes over only once it has kept up for
 * `PEOPLE_TRIAL_MS`. Each try it does not hold doubles the wait, up to `PEOPLE_RETRY_MAX_MS`.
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
  // Time left before the large model, too slow or failed, is tried again. Null while it is not waiting for that.
  private retryInMs: number | null = null
  // Tries in a row that the large model did not hold. Each doubles the wait before the next.
  private failedTries = 0
  // How long the large model has been the one in use.
  private heldMs = 0
  // The large model was too slow, so on its next try it has to keep up out of sight before it takes over.
  private isOnTrial = false
  private readonly trialRate = new ModelRate()
  private trialMs = 0
  private trialMask: MaskedFrame<VideoFrame> | null = null
  private trialArrival: number | null = null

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
    // The waits only run while there are pictures to look at, so a try never starts for a clip with its outlines saved.
    if (frame) this.pass(deltaTime)
    else this.dropTrial()
    this.follow()
    // The next one has an outline, but of an older picture than the one on show: that one waits, or the picture would step back. Not
    // during a trial, where the one on show goes on as if alone.
    if (frame && !this.isTrying() && this.next?.getLatest() && this.active.getLatest()) this.active.idle(deltaTime)
    else this.active.update(frame, deltaTime, arrivedAt)
    this.next?.update(frame, deltaTime, arrivedAt)
    if (frame) this.judgeTrial(deltaTime, arrivedAt)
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

  /** The large model is too slow here, for now. */
  lighten = (): void => {
    this.isTooSlow = true
    this.waitToRetry()
    this.follow()
  }

  /** Tries the large model again now, where it is waiting for that. */
  tryFull = (): void => {
    if (this.retryInMs !== null) this.retryInMs = 0
  }

  /** The large model is running out of sight, to show whether it keeps up now. */
  isTrying = (): boolean => this.isOnTrial && this.next === this.full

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

  private waitToRetry = (): void => {
    this.retryInMs = Math.min(PEOPLE_RETRY_BASE_MS * 2 ** this.failedTries, PEOPLE_RETRY_MAX_MS)
    this.failedTries++
    this.heldMs = 0
  }

  /** Counts the wait down, and ends it: the large model is wanted again. Holding on as the one in use clears its earlier tries. */
  private pass = (deltaTime: number): void => {
    if (!this.isStarted) return
    const step = Math.min(deltaTime, MAX_STEP_MS)
    if (this.active === this.full && !this.next) {
      this.heldMs += step
      if (this.heldMs >= PEOPLE_RETRY_HOLD_MS) this.failedTries = 0
    }
    // The wait starts once the light model is the one in use: a try before that would only undo the change to it.
    if (this.retryInMs === null || this.active !== this.light || this.next) return
    this.retryInMs -= step
    if (this.retryInMs > 0) return
    this.retryInMs = null
    this.isOnTrial = this.isTooSlow
    this.isTooSlow = false
    this.hasFullFailed = false
  }

  /** Whether the large model, out of sight, keeps up. If so it may take over, and if not it waits for its next try. */
  private judgeTrial = (deltaTime: number, arrivedAt?: number): void => {
    if (!this.isTrying()) return
    const mask = this.full.getLatest()
    const isNewPicture = arrivedAt === undefined || arrivedAt !== this.trialArrival
    this.trialRate.step(deltaTime, isNewPicture, mask !== null && mask !== this.trialMask)
    this.trialMask = mask
    this.trialArrival = arrivedAt ?? null
    const rate = this.trialRate.get()
    if (rate === null) return
    if (rate < AUTO_MASK_SLOW_PER_S) {
      this.endTrial()
      return this.waitToRetry()
    }
    this.trialMs += Math.min(deltaTime, MAX_STEP_MS)
    if (this.trialMs >= PEOPLE_TRIAL_MS) this.isOnTrial = false
  }

  /** Stops a trial, with the large model as slow as it was before it. */
  private endTrial = (): void => {
    this.full.stop()
    this.next = null
    this.isOnTrial = false
    this.isTooSlow = true
  }

  /** There is nothing to look at, so a trial says nothing: it starts over with the next picture. */
  private dropTrial = (): void => {
    if (!this.isTrying()) return
    this.endTrial()
    this.retryInMs = 0
  }

  private resetTrial = (): void => {
    this.trialRate.reset()
    this.trialMs = 0
    this.trialMask = null
    this.trialArrival = null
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
      this.resetTrial()
      wanted.start()
    }
  }

  private canTakeOver = (next: PeopleMaskModel): boolean => {
    if (next === this.full && this.isOnTrial) return false
    const latest = next.getLatest()
    const shown = this.active.getLatest()
    return latest !== null && (!shown || latest.arrivedAt >= shown.arrivedAt)
  }

  /** A large model whose failure can clear (a download, a worker that hung) is tried again after a wait. */
  private markFailed = (model: PeopleMaskModel): void => {
    if (model === this.light) {
      this.hasLightFailed = true
      return
    }
    this.hasFullFailed = true
    this.isOnTrial = false
    const state = this.full.getState()
    if (state.status === 'failed' && canFailureClear(state.reason)) this.waitToRetry()
    else this.retryInMs = null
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
