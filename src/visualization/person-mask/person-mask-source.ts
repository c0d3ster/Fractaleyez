import type * as THREE from 'three'

/** One picture from the camera: the <video> showing it, or a copy of a single frame a worker can take. */
export type CameraFrame = TexImageSource

/** A camera frame together with the mask made from it, so whoever shows the frame shows the people where the mask has them. */
export type MaskedFrame = {
  frame: CameraFrame
  /**
   * 1 on a person and 0 off them, in the red channel. It covers the whole frame in the frame's own space: the first row is the top and the
   * first column is the camera's left, not mirrored and not flipped (`flipY` false). Whoever draws it applies what the camera picture gets.
   */
  mask: THREE.Texture
}

/** Finds the people in the camera's picture: frames in, masks out. The compositor reads the newest mask, and any layer or effect can. */
export type PersonMaskSource = {
  /** Hands over the camera's newest frame (null while there is none), once per drawn frame while a region is in use. Never waits for a mask. */
  update: (frame: CameraFrame | null, deltaTime: number) => void
  /** The newest mask with the frame it was made from, or null when there is none and every region should draw as Everywhere. */
  getLatest: () => MaskedFrame | null
  dispose: () => void
}
