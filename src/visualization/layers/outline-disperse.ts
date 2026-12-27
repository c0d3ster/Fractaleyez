import { clamp01, heardLoudness, OutlineBeat } from './outline-motion'

// How long the person takes to spread out, and then to pull back in. Together under a beat at 120 BPM, so they are whole for the next one.
export const DISPERSE_OUT_MS = 90
export const DISPERSE_BACK_MS = 380
// How far the quietest beat spreads them, as a share of the Reach. The loudest spreads them the whole Reach.
const DISPERSE_QUIET_SHARE = 0.45
// How deep into a person the part that breaks up goes, in screen heights: on the quietest beat and on the loudest. The Reach does not change it.
export const BREAK_QUIET = 0.05
export const BREAK_LOUD = 0.25
// Below this share of the way out the person counts as whole, and the next beat spreads them in a new pattern. Further out, it keeps the pattern.
const HOME_SHARE = 0.15

/** The Disperse as it is drawn. */
export type DrawnDisperse = {
  /** How far the people's rim is drawn out past their outline at most, in screen heights. */
  spread: number
  /** Which pattern of rays and dust the burst has: another for each one. */
  seed: number
  /** How deep into a person the part that breaks up goes, in screen heights: more for a heavier hit. What is behind them shows through it. */
  depth: number
}

const easeOut = (share: number): number => 1 - (1 - share) ** 3
const easeInOut = (share: number): number => share * share * (3 - 2 * share)

/**
 * The Disperse: on a beat the outer part of each person breaks into pieces of many sizes that spread out past their outline, so what is
 * behind them shows through, and pull back in before the next beat. A heavier hit (heardLoudness) breaks up more of them, from
 * BREAK_QUIET to BREAK_LOUD deep, and spreads it further, up to the Reach. How far it is
 * out depends only on how long ago the beat was, so it is the same at any frame rate. A beat while it is still out spreads the same
 * pattern again from where it is, so nothing jumps.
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

  draw = (reach: number): DrawnDisperse | null => {
    if (this.ageMs === null) return null
    const loud = DISPERSE_QUIET_SHARE + (1 - DISPERSE_QUIET_SHARE) * this.loudness
    const out = this.share()
    return { spread: reach * loud * out, seed: this.seed, depth: (BREAK_QUIET + (BREAK_LOUD - BREAK_QUIET) * this.loudness) * out }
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
