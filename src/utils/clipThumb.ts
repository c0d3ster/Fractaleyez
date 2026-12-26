import clipThumbs from '../config/clipThumbs.json'

/** `people` is the same picture with everything but the people in it cut away, for a clip that has some. */
type ClipThumb = { thumb: string; duration: number; people?: string }

const CLIP_THUMBS: ReadonlyMap<string, ClipThumb> = new Map(Object.entries(clipThumbs))

/** A clip's screenshot and length, made ahead of time by `pnpm clip-thumbs`. None for the live camera, or a clip added without running it. */
export const clipThumbOf = (clip: string): ClipThumb | undefined => CLIP_THUMBS.get(clip)
