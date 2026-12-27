import { clamp01, heardLoudness, OutlineBeat } from './outline-motion'

// How long the person takes to spread out, and then to pull back in. Together under a beat at 120 BPM, so they are whole for the next one.
export const DISPERSE_OUT_MS = 90
export const DISPERSE_BACK_MS = 380
// How far the quietest beat spreads them, as a share of the Reach. The loudest spreads them the whole Reach.
const DISPERSE_QUIET_SHARE = 0.45
// How deep into a person the part that breaks up goes at the default Reach, in screen heights: on the quietest beat and on the loudest.
export const BREAK_QUIET = 0.05
export const BREAK_LOUD = 0.25
// The Reach scales that, so it sets the size of the whole effect: by this much at the shortest Reach and at the longest, and not at all
// at the default. The longest stops short of twice, so the heaviest hit still leaves the middle of a person.
const REACH_SHORTEST = 0.05
const BREAK_AT_SHORTEST = 0.4
const BREAK_AT_LONGEST = 1.6
// The Reach, in screen heights, up to which the pieces reach out evenly all round, and the one where they are at their most jagged. The
// first is the default Reach and the second the longest.
export const JAGGED_FROM = 0.25
export const JAGGED_FULL = 0.5
// Below this share of the way out the person counts as whole, and the next beat spreads them in a new pattern. Further out, it keeps the pattern.
const HOME_SHARE = 0.15

/** The Disperse as it is drawn. */
export type DrawnDisperse = {
  /** How far the furthest piece is from where it came from, in screen heights. */
  spread: number
  /** Which way the people break up: another for each burst. */
  seed: number
  /** How deep into a person the part that breaks up goes, in screen heights: more for a heavier hit. What is behind them shows through it. */
  depth: number
  /** How jagged the pieces' reach is, 0 (even all round) to 1 (thin spikes): more at a longer Reach. */
  jagged: number
}

/** How much more or less of a person breaks up at a Reach than at the default one. */
export const breakScale = (reach: number): number =>
  reach < JAGGED_FROM
    ? BREAK_AT_SHORTEST + (1 - BREAK_AT_SHORTEST) * clamp01((reach - REACH_SHORTEST) / (JAGGED_FROM - REACH_SHORTEST))
    : 1 + (BREAK_AT_LONGEST - 1) * clamp01((reach - JAGGED_FROM) / (JAGGED_FULL - JAGGED_FROM))

const easeOut = (share: number): number => 1 - (1 - share) ** 3
const easeInOut = (share: number): number => share * share * (3 - 2 * share)

/**
 * The Disperse: on a beat the outer part of each person breaks into pieces of several sizes that fly out past their outline, so what is
 * behind them shows through, and come back before the next beat. A heavier hit (heardLoudness) breaks up more of them, from
 * BREAK_QUIET to BREAK_LOUD deep at the default Reach and more or less at a longer or shorter one (breakScale), and throws the pieces further, up to the Reach. How far they are out depends only on how long ago the
 * beat was, so it is the same at any frame rate. A beat while they are still out throws the same pieces again from where they are, so
 * nothing jumps.
 */
export class OutlineDisperse {
  private ageMs: number | null = null
  private loudness = 0
  private from = 0
  private seed = 0

  step = (deltaMs: number, { isBeat, loudness, level }: OutlineBeat): void => {
    if (this.ageMs !== null) {
      this.ageMs += Math.max(0, deltaMs)
      this.loudness = heardLoudness(this.loudness, level, this.ageMs)
      if (this.ageMs >= DISPERSE_OUT_MS + DISPERSE_BACK_MS) this.ageMs = null
    }
    if (!isBeat) return
    const out = this.share()
    if (out < HOME_SHARE) this.seed++
    this.from = out
    this.ageMs = 0
    this.loudness = heardLoudness(clamp01(loudness), level, 0)
  }

  /** `extent` is how tall the shape is, as a share of the screen's height: that much less of a small one breaks up. */
  draw = (reach: number, extent = 1): DrawnDisperse | null => {
    if (this.ageMs === null) return null
    const loud = DISPERSE_QUIET_SHARE + (1 - DISPERSE_QUIET_SHARE) * this.loudness
    const out = this.share()
    const deep = (BREAK_QUIET + (BREAK_LOUD - BREAK_QUIET) * this.loudness) * breakScale(reach) * extent
    return { spread: reach * loud * out, seed: this.seed, depth: deep * out, jagged: clamp01((reach - JAGGED_FROM) / (JAGGED_FULL - JAGGED_FROM)) }
  }

  clear = (): void => {
    this.ageMs = null
    this.from = 0
  }

  /** How far out they are, 0 to 1: out fast from where the last burst left them, then back in. */
  private share = (): number => {
    if (this.ageMs === null) return 0
    if (this.ageMs < DISPERSE_OUT_MS) return this.from + (1 - this.from) * easeOut(this.ageMs / DISPERSE_OUT_MS)
    return 1 - easeInOut(clamp01((this.ageMs - DISPERSE_OUT_MS) / DISPERSE_BACK_MS))
  }
}
