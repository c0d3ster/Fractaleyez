import type { OptionGroup } from '../../config/freeOptions.config'
import type { PreviewLock } from './previewLock'

export const TRIAL_DURATION_S = 15

export type Trial = {
  /** What is remembered as previewed today (a preset's id, or `optionPreviewKey`). */
  key: string
  /** What the prompt at the end calls it. */
  name: string
  /**
   * Puts it on screen. The time starts once this is done, so anything it waits for is not counted. False when it can't show here: the
   * preview then ends at once.
   */
  show: () => void | Promise<boolean | void>
  /** The picker that stays usable while everything else is locked. Without one, all of the config is. */
  openPicker?: OptionGroup
}

export type TrialState = { modalVisible: boolean; name: string; secondsLeft: number | null }

type TrialDeps<Look> = {
  lock: PreviewLock
  snapshot: () => Look
  revert: (look: Look) => void
  isPreviewedToday: (key: string) => boolean
  recordPreview: (key: string) => void
  /** Counts the whole looks loaded. Given when `show` loads none itself: a preset that loads over the preview then stays when it ends. */
  loadCount?: () => number
}

const IDLE: TrialState = { modalVisible: false, name: '', secondsLeft: null }

/**
 * The premium preview: 15 seconds of something the plan doesn't include with the config controls locked, then a prompt, and the look from
 * before it once that is dismissed. Once per key per local day, counted from when it shows: one that never did, or was ended before, is
 * still to come. Only one runs at a time, whichever window or picker started it (`PreviewLock`).
 */
export class PreviewTrial<Look> {
  private state = IDLE
  private look: Look | null = null
  private loadsBefore = 0
  private timer: ReturnType<typeof setTimeout> | null = null
  private ticker: ReturnType<typeof setInterval> | null = null
  // Counts the previews started and ended, so one that ended while it was getting ready starts no countdown.
  private run = 0
  private readonly listeners = new Set<() => void>()

  constructor(private readonly deps: TrialDeps<Look>) {}

  getState = (): TrialState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /**
   * The look from before the preview, or null when none is running. It still runs while its prompt is up. Once a preset has loaded over
   * the preview, that look is gone, and this is the one on screen.
   */
  getLook = (): Look | null => (this.look !== null && this.isReplaced() ? this.deps.snapshot() : this.look)

  /** False (nothing shown) when it was already previewed today. */
  start = ({ key, name, show, openPicker }: Trial): boolean => {
    const { lock, snapshot, isPreviewedToday, recordPreview, loadCount } = this.deps
    if (isPreviewedToday(key)) return false
    this.clearTimers()
    // First, so another preview has put its look back before this one takes its snapshot.
    lock.take(this.dismiss, openPicker)
    // The look from before the first preview, kept across back-to-back previews, unless a preset has loaded since.
    if (this.look === null || this.isReplaced()) {
      this.look = snapshot()
      this.loadsBefore = loadCount?.() ?? 0
    }
    this.setState({ modalVisible: false, name, secondsLeft: null })
    const run = ++this.run
    void Promise.resolve(show()).then((shown) => {
      if (run !== this.run) return
      if (shown === false) {
        this.dismiss()
        return
      }
      recordPreview(key)
      this.startCountdown()
    })
    return true
  }

  /** Ends the preview without putting the old look back (a preset is loading over it, or the plan includes it now). */
  cancel = (): void => {
    this.deps.lock.endOther(this.dismiss)
    this.clearTimers()
    this.look = null
    this.setState(IDLE)
    this.deps.lock.release(this.dismiss)
  }

  /** Ends the preview and puts back the look from before it. */
  dismiss = (): void => {
    this.clearTimers()
    const { look } = this
    this.look = null
    this.setState(IDLE)
    if (look !== null && !this.isReplaced()) this.deps.revert(look)
    this.deps.lock.release(this.dismiss)
  }

  private isReplaced = (): boolean => (this.deps.loadCount?.() ?? 0) !== this.loadsBefore

  private startCountdown = (): void => {
    this.setState({ ...this.state, secondsLeft: TRIAL_DURATION_S })
    this.ticker = setInterval(() => {
      const { secondsLeft } = this.state
      if (secondsLeft !== null && secondsLeft > 1) this.setState({ ...this.state, secondsLeft: secondsLeft - 1 })
    }, 1000)
    this.timer = setTimeout(() => {
      if (this.isReplaced()) {
        this.dismiss()
        return
      }
      this.clearTimers()
      // The controls stay locked behind the prompt: the previewed look is still showing until it is dismissed.
      this.setState({ ...this.state, secondsLeft: null, modalVisible: true })
    }, TRIAL_DURATION_S * 1000)
  }

  private clearTimers = (): void => {
    this.run++
    if (this.timer !== null) clearTimeout(this.timer)
    if (this.ticker !== null) clearInterval(this.ticker)
    this.timer = null
    this.ticker = null
  }

  private setState = (state: TrialState): void => {
    this.state = state
    ;[...this.listeners].forEach((listener) => listener())
  }
}
