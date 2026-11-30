import * as THREE from 'three'

/**
 * A <video> as a texture that uploads only when `needsUpdate` is set (by our frame callback). Unlike THREE.VideoTexture it runs no frame
 * loop of its own, which would mark every new frame dirty and undo the upload rate. Marked a video texture so three uploads each frame
 * with texImage2D, sized to the frame: a plain Texture gets fixed storage sized on its first upload, before the clip has a frame.
 */
export class ClipTexture extends THREE.Texture<HTMLVideoElement> {
  readonly isVideoTexture = true
  /** Called by three before each draw for a video texture; uploads are ours to mark. */
  update = (): void => undefined
}
