import {
  AUTO_BUSY_MAX_MS,
  AUTO_BUSY_SETTLE_MS,
  AUTO_CLIMB_AFTER_MS,
  AUTO_COST_CHANGE_RATIO,
  AUTO_DISTURB_MS,
  AUTO_EVAL_MS,
  AUTO_MASK_GOOD_PER_S,
  AUTO_MASK_SLOW_PER_S,
  AUTO_PROBE_WATCH_MS,
  AUTO_RETRY_BASE_MS,
  AUTO_RETRY_MAX_MS,
  AUTO_ROUGH_FACTOR,
  AUTO_ROUGH_MIN_MS,
  AUTO_SEVERE_FACTOR,
  AUTO_SEVERE_WEIGHT,
  AUTO_SLOW_FACTOR,
  AUTO_SLOW_FOR_MS,
  AUTO_SLOW_MAX_MS,
  AUTO_SLOW_MIN_MS,
  AUTO_STEP_SETTLE_MS,
  AUTO_TIERS,
  AUTO_VIDEO_DROP_LIMIT,
  QualityTier,
} from '../config/quality.config'
import type { MaskReading } from './person-mask/model-rate'

// Display refresh is estimated from the fastest full window seen, never slower than 60Hz (browsers do not run slower displays) or faster than this.
const REFRESH_SLOWEST_MS = 1000 / 60
const REFRESH_FASTEST_MS = 1000 / 240
// A scene so heavy that only a few frames fit in a window is the one Auto most needs to judge, so any frame counts.
const MIN_WINDOW_FRAMES = 1
// A window this full is trusted to show the display's own refresh rate when it is running well.
const REFRESH_WINDOW_FRAMES = 30

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] ?? 0
}

const percentile95 = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0
}

const clamp = (value: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, value))

// Each window's share of dropped video frames is blended into a running figure, so one dropped frame in a short window does not count as trouble.
const VIDEO_DROP_SMOOTHING = 0.2

/**
 * Why Auto last moved between tiers, and when (`at` is the same clock as the `now` passed to `evaluate`). The reason is short enough
 * for one line of the Performance panel: "slow 22 / 41 ms" (median / 95th percentile), "masks 5.2/s" or "10 s clean".
 */
export type AutoChange = { from: QualityTier; to: QualityTier; reason: string; at: number }

/** The last window's frame times and the limits they are judged against, for the Performance panel's debug rows. */
export type FrameDiagnostics = {
  /** Median and 95th percentile of the last window of display frame times (ms); null before the first window. */
  frameMs: number | null
  p95Ms: number | null
  /** A window counts as slow when its median is above `slowAboveMs`, or its 95th percentile is above `roughAboveMs`. */
  slowAboveMs: number
  roughAboveMs: number
}

/** What decides Auto's next move, for the Performance panel. */
export type AutoDiagnostics = FrameDiagnostics & {
  /** How long frames must stay slow before Auto steps down. */
  slowLimitMs: number
  /** Share of video frames being dropped (smoothed), against the share at which Auto will not step up. */
  videoDropShare: number
  videoDropLimit: number
  /** How long frames must stay clean before Auto tries the next tier up (null: never on frames alone). */
  climbAfterMs: number | null
  /** Time left on a step up that is on trial (0 when none). */
  probationLeftMs: number
  /** Time left before Auto may step up again after stepping down (0 when it may). */
  retryInMs: number
  /** The last move, with how long ago it was (not a timestamp, since the panel can run in a window with its own clock). */
  lastChange: (Omit<AutoChange, 'at'> & { agoMs: number }) | null
}

/**
 * How smooth the page has been, for the Performance panel: the time since the last trouble when there has been none (positive), or
 * minus the time frames have been slow without a break (negative, and at the slow limit Auto steps down). Null while loading,
 * when frame times say nothing.
 */
export type Smoothness = { loading: boolean; ms: number }

export type GovernorOptions = {
  /** How long frames must stay clean before Auto tries the next tier up; null never climbs on frames alone. */
  climbAfterMs?: number | null
  /** Only measure: never step a tier up or down. For a fixed tier, where the Performance panel still wants to say how smooth it is. */
  observeOnly?: boolean
}

/**
 * Decides which tier Auto should draw at from the frame times it is fed. Steps down one tier after the frames have been slow for
 * a stretch. Steps up one tier after the frames have been clean for a stretch, but not before a wait since it last stepped down:
 * `AUTO_RETRY_BASE_MS`, doubling (up to `AUTO_RETRY_MAX_MS`) each time a step up turns slow within `AUTO_PROBE_WATCH_MS` and so
 * has to step back down, and back to the base once one holds. That keeps a machine that cannot hold a tier from flip-flopping, and
 * lets one that merely had a bad moment try again soon. While people regions are in use the rate of the person mask counts the same way:
 * too few masks step down, and a step up needs enough of them as well as clean frames. Knows nothing about the page: the caller passes
 * in time, frame times and an estimate of the scene's cost (only used to tell that the scene changed, which makes the frames around it
 * unreliable).
 */
export class QualityGovernor {
  private tierIndex: number
  private deltas: number[] = []
  private slowMs = 0
  private graceUntil = 0
  // When the current run of loading began (null when nothing is loading), and whether frames are being ignored because of it or a disturbance.
  private busySince: number | null = null
  private loading = false
  private lastEvalAt: number | null = null
  private lastCost: number | null = null
  // While a step up is on trial: the time it has until it counts as a success (0 when none is).
  private probationUntil = 0
  private refreshMs = REFRESH_SLOWEST_MS
  private cleanMs = 0
  private videoDrop = 0
  // The mask rate's own clocks, since the frames' ones are also the Performance panel's smooth time.
  private maskRate: number | null = null
  private isRegionInUse = false
  private maskSlowMs = 0
  private maskGoodMs = 0
  // The tier the masks first stepped down from, until Auto is back on it or slow frames step it down too.
  private maskDropFrom: number | null = null
  // The wait before the next step up is there because of the masks.
  private isMaskRetry = false
  // No step up before this time, and how many steps up in a row have had to be undone (each doubles the wait).
  private retryAt = 0
  private failedClimbs = 0
  private lastWindow: { frameMs: number; p95Ms: number } | null = null
  private lastChange: AutoChange | null = null
  private readonly climbAfterMs: number | null
  private readonly observeOnly: boolean

  constructor(start: QualityTier, { climbAfterMs = AUTO_CLIMB_AFTER_MS, observeOnly = false }: GovernorOptions = {}) {
    const index = AUTO_TIERS.indexOf(start)
    this.tierIndex = index === -1 ? AUTO_TIERS.length - 1 : index
    this.climbAfterMs = climbAfterMs
    this.observeOnly = observeOnly
    // Nothing has been seen yet, so there is nothing to call smooth until the first window.
    this.loading = true
  }

  getTier = (): QualityTier => AUTO_TIERS[this.tierIndex]!

  /** Whether Auto is below where the frame times alone had it, because of slow masks. */
  isLoweredByMasks = (): boolean => this.maskDropFrom !== null

  getDiagnostics = (now: number): AutoDiagnostics => ({
    frameMs: this.lastWindow?.frameMs ?? null,
    p95Ms: this.lastWindow?.p95Ms ?? null,
    slowAboveMs: this.slowThresholdMs(),
    roughAboveMs: this.roughThresholdMs(),
    slowLimitMs: AUTO_SLOW_FOR_MS,
    videoDropShare: this.videoDrop,
    videoDropLimit: AUTO_VIDEO_DROP_LIMIT,
    climbAfterMs: this.climbAfterMs,
    probationLeftMs: this.probationUntil === 0 ? 0 : Math.max(0, this.probationUntil - now),
    retryInMs: Math.max(0, this.retryAt - now),
    lastChange: this.lastChange ? { from: this.lastChange.from, to: this.lastChange.to, reason: this.lastChange.reason, agoMs: now - this.lastChange.at } : null,
  })

  getSmoothness = (): Smoothness => ({ loading: this.loading, ms: this.slowMs > 0 ? -this.slowMs : this.cleanMs })

  // A median frame time above this is slow: 1.4 display refreshes, kept between the limits.
  private slowThresholdMs = (): number => clamp(this.refreshMs * AUTO_SLOW_FACTOR, AUTO_SLOW_MIN_MS, AUTO_SLOW_MAX_MS)

  // A 95th percentile frame above this is rough: 2.5 display refreshes, never below AUTO_ROUGH_MIN_MS.
  private roughThresholdMs = (): number => Math.max(this.refreshMs * AUTO_ROUGH_FACTOR, AUTO_ROUGH_MIN_MS)

  private recordChange = (now: number, from: number, reason: string): void => {
    this.lastChange = { from: AUTO_TIERS[from]!, to: this.getTier(), reason, at: now }
  }

  /** One frame's time in ms (the gap between display frames, not just the drawn ones). */
  push = (frameMs: number): void => {
    this.deltas.push(frameMs)
  }

  /** The frames so far do not describe the scene any more (a resize, a tab refocus, a manual change). Another call before the time is up pushes it back. */
  disturb = (now: number, forMs = AUTO_DISTURB_MS): void => {
    this.graceUntil = Math.max(this.graceUntil, now + forMs)
    this.restartClocks()
  }

  private restartClocks = (): void => {
    this.deltas = []
    this.slowMs = 0
    this.cleanMs = 0
    this.maskSlowMs = 0
    this.maskGoodMs = 0
  }

  /**
   * Call every `AUTO_EVAL_MS` or so with the current time and the scene's estimated cost. Returns the tier to draw at.
   * `capped` says the tier being drawn is frame-capped, so its frame times are the cap's and say nothing about load.
   * `videoDropRate` is the share of video frames dropped since the last call (0 with no video).
   * `busy` says something is loading (see `LoadTracker`): frames are ignored until it is done and `AUTO_BUSY_SETTLE_MS` has passed, or
   * `AUTO_BUSY_MAX_MS` has gone by, so a load that never ends cannot stop Auto judging for good.
   * `masks` is how many person masks a second the model can make; null (no region in use) leaves everything to the frames, and 'unknown'
   * (a region is in use, but the rate cannot be told yet) holds the next step up.
   */
  evaluate = (now: number, cost: number, capped: boolean, videoDropRate = 0, busy = false, masks: MaskReading = null): QualityTier => {
    this.videoDrop += (videoDropRate - this.videoDrop) * VIDEO_DROP_SMOOTHING
    const elapsed = this.lastEvalAt === null ? AUTO_EVAL_MS : now - this.lastEvalAt
    this.lastEvalAt = now
    this.watchCost(now, cost)
    if (this.waitOutLoading(now, busy)) {
      this.restartClocks()
      return this.getTier()
    }
    this.judgeMasks(elapsed, masks)
    return this.judgeFrames(now, elapsed, capped)
  }

  // Whether frames should be ignored now: something is loading (within the cap), or a disturbance or a step has not settled.
  private waitOutLoading = (now: number, busy: boolean): boolean => {
    if (!busy) this.busySince = null
    else this.busySince ??= now
    const loadingNow = busy && this.busySince !== null && now - this.busySince < AUTO_BUSY_MAX_MS
    if (loadingNow) this.graceUntil = Math.max(this.graceUntil, now + AUTO_BUSY_SETTLE_MS)
    this.loading = now < this.graceUntil
    return this.loading
  }

  // A change in what the scene draws makes the frames around it unreliable, so they are ignored for a while.
  private watchCost = (now: number, cost: number): void => {
    const previous = this.lastCost
    this.lastCost = cost
    if (previous === null) return
    if (Math.abs(cost - previous) <= Math.max(previous, Number.EPSILON) * AUTO_COST_CHANGE_RATIO) return
    this.disturb(now)
  }

  // Runs on capped tiers too: a frame cap hides slow frames, not slow masks.
  private judgeMasks = (elapsed: number, masks: MaskReading): void => {
    const rate = typeof masks === 'number' ? masks : null
    this.maskRate = rate
    this.isRegionInUse = masks !== null
    this.maskSlowMs = rate !== null && rate < AUTO_MASK_SLOW_PER_S ? this.maskSlowMs + elapsed : 0
    this.maskGoodMs = rate !== null && rate >= AUTO_MASK_GOOD_PER_S ? this.maskGoodMs + elapsed : 0
    if (this.isRegionInUse || !this.isMaskRetry) return
    // The regions are off, and what the masks could not hold says nothing about the frames.
    this.isMaskRetry = false
    this.retryAt = 0
    this.failedClimbs = 0
  }

  private judgeFrames = (now: number, elapsed: number, capped: boolean): QualityTier => {
    const frames = this.deltas
    this.deltas = []
    if (frames.length < MIN_WINDOW_FRAMES) return this.getTier()
    const frameMs = median(frames)
    if (frames.length >= REFRESH_WINDOW_FRAMES) this.refreshMs = clamp(Math.min(this.refreshMs, frameMs), REFRESH_FASTEST_MS, REFRESH_SLOWEST_MS)
    const p95Ms = percentile95(frames)
    this.lastWindow = { frameMs, p95Ms }
    // A tier whose cap is slow is drawn at the cap's own pace, so its frames never count as slow.
    const slow = frameMs > this.slowThresholdMs() || p95Ms > this.roughThresholdMs()
    // A stall (a median frame several times the slow limit) counts double, so a machine that is really struggling steps down sooner.
    const severe = frameMs > this.slowThresholdMs() * AUTO_SEVERE_FACTOR
    this.slowMs = !capped && slow ? this.slowMs + elapsed * (severe ? AUTO_SEVERE_WEIGHT : 1) : 0
    // Dropped video frames stop a climb even when the frame times look fine; they do not step a tier down by themselves.
    const struggling = this.slowMs > 0 || this.videoDrop > AUTO_VIDEO_DROP_LIMIT
    this.cleanMs = struggling ? 0 : this.cleanMs + elapsed
    if (this.observeOnly) return this.getTier()
    if (this.slowMs === 0 && this.maskSlowMs === 0 && this.probationUntil !== 0 && now >= this.probationUntil) this.passProbation()
    if (Math.max(this.slowMs, this.maskSlowMs) >= AUTO_SLOW_FOR_MS && this.tierIndex > 0) return this.stepDown(now)
    return this.climbIfClean(now)
  }

  // Stepping down during a step up's trial means that step up failed, which doubles the wait before the next one.
  private stepDown = (now: number): QualityTier => {
    const slowWindow = this.lastWindow
    const isForMasks = this.slowMs < AUTO_SLOW_FOR_MS
    const reason = isForMasks
      ? `masks ${(this.maskRate ?? 0).toFixed(1)}/s`
      : slowWindow ? `slow ${slowWindow.frameMs.toFixed(0)} / ${slowWindow.p95Ms.toFixed(0)} ms` : `slow ${AUTO_SLOW_FOR_MS / 1000} s`
    this.isMaskRetry = isForMasks
    this.maskDropFrom = isForMasks ? this.maskDropFrom ?? this.tierIndex : null
    this.failedClimbs = this.probationUntil !== 0 ? this.failedClimbs + 1 : 0
    this.retryAt = now + Math.min(AUTO_RETRY_BASE_MS * 2 ** this.failedClimbs, AUTO_RETRY_MAX_MS)
    this.tierIndex--
    this.recordChange(now, this.tierIndex + 1, reason)
    this.probationUntil = 0
    this.settle(now)
    return this.getTier()
  }

  // Frames have been clean for a while and the wait since the last step down is over: try the next tier, and watch it for `AUTO_PROBE_WATCH_MS`.
  private climbIfClean = (now: number): QualityTier => {
    if (this.climbAfterMs === null || this.probationUntil !== 0) return this.getTier()
    if (this.tierIndex >= AUTO_TIERS.length - 1 || this.cleanMs < this.climbAfterMs || now < this.retryAt) return this.getTier()
    if (this.isRegionInUse && this.maskGoodMs < this.climbAfterMs) return this.getTier()
    const cleanSeconds = Math.round(this.cleanMs / 1000)
    this.tierIndex++
    if (this.maskDropFrom !== null && this.tierIndex >= this.maskDropFrom) this.maskDropFrom = null
    this.recordChange(now, this.tierIndex - 1, `${cleanSeconds} s clean`)
    this.probationUntil = now + AUTO_PROBE_WATCH_MS
    this.settle(now)
    return this.getTier()
  }

  // The step up held, so the wait before the next failure starts from the base again.
  private passProbation = (): void => {
    this.probationUntil = 0
    this.failedClimbs = 0
  }

  private settle = (now: number): void => {
    this.graceUntil = now + AUTO_STEP_SETTLE_MS
    this.restartClocks()
  }
}
