import type * as THREE from 'three'

import type { Mask, PersonShape } from './masks'

/** One picture from the camera or a clip: the <video> showing it, or a copy of a single frame a worker can take. */
export type CameraFrame = TexImageSource

/**
 * Where a scaled-up mask goes from no person to person, either side of the outline at 0.5. Wider is softer, up to a point: further out shows a
 * rim of the background around everyone, and further in fades the parts of a person the model is unsure of.
 */
export const PERSON_EDGE = [0.4, 0.6] as const

/** A camera frame together with the mask made from it, so whoever shows the frame shows the people where the mask has them. */
export type MaskedFrame<Frame extends CameraFrame = CameraFrame> = {
  frame: Frame
  /** What that frame was taken from: the <video> given to `update`. */
  takenFrom: CameraFrame
  /**
   * How sure it is that a person is there, in the red channel: 1 on them, 0 off them and 0.5 on the outline. It is coarse, so whoever draws
   * it sharpens it after scaling it up, with a smoothstep between the two `PERSON_EDGE` values. It covers the whole frame in the frame's own
   * space: the first row is the top and the first column is the camera's left, not mirrored and not flipped (`flipY` false). Whoever draws
   * it applies what the camera picture gets.
   */
  mask: THREE.Texture
  /** The values in `mask`, for whoever works something out from them on the CPU (the distance from the outline). 128 is the outline. */
  cells: Mask
  /** Each person in the frame on their own, the largest first, for whoever follows one of them. Empty with nobody there. */
  people: readonly PersonShape[]
  /** Whether anyone is in the frame. With nobody there `mask` keeps the last person's, so they can be faded out: draw it only as far as that fade. */
  hasPeople: boolean
  /** When the picture came (`performance.now()`). */
  arrivedAt: number
}

/** Finds the people in the camera's picture: frames in, masks out. The compositor reads the newest mask, and any layer or effect can. */
export type PersonMaskSource = {
  /**
   * Hands over the camera's newest frame (null while there is none), once per drawn frame while a region is in use. Never waits for a mask.
   * `arrivedAt` is when that frame came: the same time again means the same frame, which needs no second mask. Left out, it is a new one.
   */
  update: (frame: CameraFrame | null, deltaTime: number, arrivedAt?: number) => void
  /** The newest mask with the frame it was made from, or null when there is none and every region should draw as Everywhere. */
  getLatest: () => MaskedFrame | null
  dispose: () => void
}
