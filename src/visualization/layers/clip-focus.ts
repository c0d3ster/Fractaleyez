import clipFocus from '../../config/clipFocus.json'
import { clipOutlinesUrl, isLiveClip } from '../../config/video.config'

type Focus = { rate: number; path: readonly number[] }

const FOCUS: ReadonlyMap<string, Focus> = new Map(Object.entries(clipFocus))

/** Whether somebody may be seen in it: the camera, a built-in clip with somebody in it, or a clip nobody has looked through yet. */
export const showsPeople = (clip: string): boolean => isLiveClip(clip) || FOCUS.has(clip) || clipOutlinesUrl(clip) === null

/** Where the largest person in a built-in clip is at this time, as a share of its width, smoothed to be followed. Null for a clip with nobody in it. */
export const focusAt = (clip: string, seconds: number): number | null => {
  const focus = FOCUS.get(clip)
  if (!focus) return null
  const at = Math.min(Math.max(seconds, 0) * focus.rate, focus.path.length - 1)
  const before = focus.path[Math.floor(at)]
  const after = focus.path[Math.ceil(at)]
  return before === undefined || after === undefined ? null : before + (after - before) * (at % 1)
}
