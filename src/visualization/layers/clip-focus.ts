import clipFocus from '../../config/clipFocus.json'

type Focus = { rate: number; path: readonly number[] }

const FOCUS: ReadonlyMap<string, Focus> = new Map(Object.entries(clipFocus))

/** Where the largest person in a built-in clip is at this time, as a share of its width, smoothed to be followed. Null for a clip with nobody in it. */
export const focusAt = (clip: string, seconds: number): number | null => {
  const focus = FOCUS.get(clip)
  if (!focus) return null
  const at = Math.min(Math.max(seconds, 0) * focus.rate, focus.path.length - 1)
  const before = focus.path[Math.floor(at)]
  const after = focus.path[Math.ceil(at)]
  return before === undefined || after === undefined ? null : before + (after - before) * (at % 1)
}
