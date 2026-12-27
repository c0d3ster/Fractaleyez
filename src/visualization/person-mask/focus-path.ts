import type { PersonShape } from './masks'

/** Points a second in a saved path. In between it is a straight line, which the smoothing makes invisible. */
export const FOCUS_RATE = 10
// How much the path is smoothed: it looks this far either way, like someone who knows where the dancer is going, so it glides instead of
// chasing her. Shorter keeps a little more of her in view and swings faster.
const SMOOTH_SECONDS = 0.5
const DECIMALS = 1e4

/**
 * Where to point a crop that follows the largest person through a clip: the middle of their box as a share of the clip's width, FOCUS_RATE times a
 * second. While nobody is there it stays where they were last. Null for a clip with nobody in it.
 */
export const focusPath = (frames: readonly (readonly PersonShape[])[], fps: number): number[] | null => {
  const areaOf = ({ box: [left, top, right, bottom] }: PersonShape): number => (right - left) * (bottom - top)
  const middles = frames.map((people) => {
    const largest = people.reduce<PersonShape | null>((best, person) => (best && areaOf(best) >= areaOf(person) ? best : person), null)
    return largest && (largest.box[0] + largest.box[2]) / 2
  })
  let last = middles.find((middle) => middle !== null) ?? null
  if (last === null) return null
  const held = middles.map((middle) => {
    last = middle ?? last
    return last ?? 0.5
  })
  const reach = Math.ceil(SMOOTH_SECONDS * fps * 3)
  const weights = Array.from({ length: reach * 2 + 1 }, (_, i) => Math.exp(-0.5 * ((i - reach) / (SMOOTH_SECONDS * fps)) ** 2))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const at = (frame: number): number => held[Math.min(Math.max(frame, 0), held.length - 1)] ?? 0.5
  return Array.from({ length: Math.ceil((frames.length / fps) * FOCUS_RATE) + 1 }, (_, i) => {
    const middle = Math.round((i / FOCUS_RATE) * fps)
    return Math.round((weights.reduce((sum, weight, k) => sum + weight * at(middle + k - reach), 0) / total) * DECIMALS) / DECIMALS
  })
}
