import type * as THREE from 'three'

/**
 * The part of a video picture that is on the screen, as shares of the picture: `x` from its own left edge (not mirrored) and `y` from its top.
 * It is always centered top to bottom.
 */
export type Crop = { x: number; y: number; width: number; height: number }

export const FULL_CROP: Crop = { x: 0, y: 0, width: 1, height: 1 }

const clamp = (value: number, max: number): number => Math.min(Math.max(value, 0), max)

/**
 * The largest part of a picture that has the screen's proportions, so it fills the screen without being stretched. `focus` is what to keep in
 * the middle, as a share of the picture's width; it stops at the edges. Both aspects are width over height, and an unknown one crops nothing.
 */
export const cropToFill = (pictureAspect: number, screenAspect: number, focus = 0.5): Crop => {
  const share = screenAspect / pictureAspect
  if (!Number.isFinite(share) || share <= 0) return FULL_CROP
  if (share >= 1) return { x: 0, y: (1 - 1 / share) / 2, width: 1, height: 1 / share }
  return { x: clamp(focus - share / 2, 1 - share), y: 0, width: share, height: 1 }
}

export const isSameCrop = (a: Crop, b: Crop): boolean => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

/** Where a point of the picture, in shares from its top left, is on the screen. */
export const toScreen = ({ x, y }: { x: number; y: number }, crop: Crop, isMirrored: boolean): { x: number; y: number } => {
  const across = (x - crop.x) / crop.width
  return { x: isMirrored ? 1 - across : across, y: (y - crop.y) / crop.height }
}

/** The proportions of the whole picture as it is drawn on a screen of this aspect: its own when it is cropped, the screen's when it is stretched. */
export const drawnAspect = (screenAspect: number, { width, height }: Crop): number => (screenAspect * height) / width

/** Draws only the crop of a picture on a full-screen quad, mirrored for the camera. */
export const applyCrop = (texture: THREE.Texture, { x, y, width, height }: Crop, isMirrored: boolean): void => {
  texture.repeat.set(isMirrored ? -width : width, height)
  texture.offset.set(isMirrored ? x + width : x, y)
}
