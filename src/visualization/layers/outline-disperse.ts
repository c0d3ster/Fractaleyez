import { clamp01, heardLoudness, OutlineBeat } from './outline-motion'

// How long the fragments take to fly out, and then to pull back in. Together under a beat at 120 BPM, so they are home for the next one.
export const DISPERSE_OUT_MS = 90
export const DISPERSE_BACK_MS = 380
// How far the quietest beat throws them, as a share of the Reach. The loudest throws them the whole Reach.
const DISPERSE_QUIET_SHARE = 0.45
// The smallest fragments' side in screen heights: about 10 pixels on a 1080p screen at the shortest Reach, and 19 at the longest.
const CELL_BASE = 0.008
const CELL_PER_REACH = 0.02
// Below this share of the way out the fragments count as home, and the next beat breaks the outline up anew. Further out, it throws the same ones again.
const HOME_SHARE = 0.15

/** The Disperse's fragments as they are drawn. */
export type DrawnDisperse = {
  /** How far the furthest fragment is from where it came from, in screen heights. */
  spread: number
  /** Which way the outline is broken up: another for each burst. */
  seed: number
  /** The side of the smallest fragments, in screen heights. */
  cell: number
  /** The furthest a fragment gets at this Reach, which is where it has faded out. */
  limit: number
}

const easeOut = (share: number): number => 1 - (1 - share) ** 3
const easeInOut = (share: number): number => share * share * (3 - 2 * share)

/**
 * The Disperse: on a beat the people's outline breaks into square fragments that fly out from it, the small ones furthest, and pull back
 * in before the next beat. A louder beat throws them further (heardLoudness), up to the Reach. Where they are depends only on how long
 * ago the beat was, so it is the same at any frame rate. A beat while they are still out throws the same fragments again from where they
 * are, so nothing jumps.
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
    return { spread: reach * loud * this.share(), seed: this.seed, cell: CELL_BASE + CELL_PER_REACH * reach, limit: reach }
  }

  clear = (): void => {
    this.ageMs = null
    this.from = 0
  }

  /** How far out the fragments are, 0 to 1: out fast from where the last burst left them, then back in. */
  private share = (): number => {
    if (this.ageMs === null) return 0
    if (this.ageMs < DISPERSE_OUT_MS) return this.from + (1 - this.from) * easeOut(this.ageMs / DISPERSE_OUT_MS)
    return 1 - easeInOut(clamp01((this.ageMs - DISPERSE_OUT_MS) / DISPERSE_BACK_MS))
  }
}
