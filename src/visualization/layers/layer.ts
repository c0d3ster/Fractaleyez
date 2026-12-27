import * as THREE from 'three'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'

/** One drawable layer. Draws into the target it is handed and never touches the screen. */
export type Layer = {
  render: (target: THREE.WebGLRenderTarget, deltaTime: number, audio: AudioSnapshot) => void
  /**
   * Called once every frame the layer is in the stack, before the layers draw and whether or not this one does (at opacity 0 it does not):
   * for what has to go on while it is not drawn. Omitted means nothing does.
   */
  update?: (deltaTime: number) => void
  /** Called with the drawing buffer size in pixels; the layer's own target is sized by the compositor. */
  resize: (width: number, height: number) => void
  dispose: () => void
  /** True for a layer whose own parts hide each other; its target gets a depth buffer. Omitted means none. */
  needsDepth?: boolean
  /** False while what the layer shows is still loading (its image, its clip), so at startup it joins once there is something to see. Omitted means ready. */
  isReady?: () => boolean
  /**
   * Compiles the programs the layer draws with, without holding up a frame (see compileScene). Called once the layer is ready, and it joins
   * when the promise resolves, so its first frame does not stall on a shader compile. Omitted means nothing to compile ahead.
   */
  compile?: () => Promise<void>
  /**
   * When the programs can compile, if earlier than isReady (they depend on the materials, not on what has loaded into them): the compile
   * starts then, so it is not queued behind the other layers' in the GPU process when the layer is ready. Omitted means once it is ready.
   */
  canCompile?: () => boolean
  /** When it returns false the layer is skipped this frame, same as a disabled one. Omitted means always active. */
  isActive?: () => boolean
  /** When it returns true the layer fades out even though it is enabled (e.g. video with every clip unselected). */
  isFadingOut?: () => boolean
  /**
   * What the layer drew this frame that shows off its region too, behind the people: a picture whose alpha says where (the Video layer's
   * trails). Asked after `render`. Null or omitted means nothing does, and the compositor draws as it always has.
   */
  getRegionSpill?: () => THREE.Texture | null

  /** Whether what getRegionSpill gives counts as the people for the other layers' regions (Mask Layers). Omitted means it does. */
  isSpillMasking?: () => boolean

  /** Whether it goes by this layer's own region as the people do, so it is cut out where they are (a silhouette). Omitted means it always shows. */
  isSpillCutOut?: () => boolean
  /**
   * Called on the frame the layer starts to show again after being hidden, before it draws: whatever changed meanwhile applies at once, since
   * easing or crossfading into it would show the old look first. Omitted means nothing eases.
   */
  onShown?: () => void
  /** Called every frame the layer is fully faded out (effective and target opacity 0), e.g. to free its resources. */
  onHidden?: () => void
}
