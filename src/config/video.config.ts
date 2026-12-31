/** The clip entry that plays the live camera feed instead of a file. */
export const LIVE_CLIP = 'realtime'

export const isLiveClip = (clip: string): boolean => clip === LIVE_CLIP

/**
 * The live feed plays as long as it is selected, so it is never mixed with clips: a list that has it plays only it.
 * Presets edited by hand (or saved before the UI kept the two apart) may still carry both.
 */
export const normalizeClips = (clips: string[]): string[] => (clips.some(isLiveClip) ? [LIVE_CLIP] : clips)

/**
 * Lighter encodes served in place of a full-size clip. Presets keep the original name, so this maps at load time.
 * `?fullres=1` in the address plays the originals, for load testing against the heavy files.
 */
const LIGHT_CLIPS: Record<string, string> = {
  'galaxy.mp4': 'galaxy-1080.mp4',
}

const wantsFullRes = (): boolean => {
  try {
    return new URLSearchParams(window.location.search).get('fullres') === '1'
  } catch {
    return false
  }
}

/** The file to load for a clip name. */
export const clipUrl = (clip: string, fullRes: boolean = wantsFullRes()): string => {
  if (fullRes) return clip
  return LIGHT_CLIPS[clip] ?? clip
}

// The built-in clips whose people were found ahead of time (`pnpm clip-outlines`), so the people model never has to look at them.
/** A clip with somebody in it from start to end, for the tour to show what the people's effects do. */
export const PERSON_CLIP = 'shuffling.mp4'

const CLIPS_WITH_OUTLINES: ReadonlySet<string> = new Set(['galaxy.mp4', 'earth.mp4', 'shuffling.mp4'])

/** Where a clip's saved outlines are, or null for a clip or a camera without any. */
export const clipOutlinesUrl = (clip: string): string | null =>
  CLIPS_WITH_OUTLINES.has(clip) ? `/clip-outlines/${clip.replace(/\.[^.]+$/, '')}.outlines` : null

// Drawn over the whole screen whatever its shape, where every other clip is cropped to fill it: the galaxy is square, so a crop would cut off
// half of it on a wide screen, and it looks right stretched.
const STRETCHED_CLIPS: ReadonlySet<string> = new Set(['galaxy.mp4'])

export const isStretchedClip = (clip: string): boolean => STRETCHED_CLIPS.has(clip)

export const videoConfig = {
  clips: ['galaxy.mp4', 'earth.mp4'],
  allClips: ['galaxy.mp4', 'earth.mp4', 'shuffling.mp4', LIVE_CLIP],
  index: 0,
}
