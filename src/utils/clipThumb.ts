import clipThumbs from '../config/clipThumbs.json'

type ClipThumb = { thumb: string; duration: number }

const CLIP_THUMBS: ReadonlyMap<string, ClipThumb> = new Map(Object.entries(clipThumbs))

/** A clip's screenshot and length, made ahead of time by `pnpm clip-thumbs`. None for the live camera, or a clip added without running it. */
export const clipThumbOf = (clip: string): ClipThumb | undefined => CLIP_THUMBS.get(clip)
