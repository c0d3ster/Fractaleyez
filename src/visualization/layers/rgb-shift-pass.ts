import * as THREE from 'three'
import { Pass } from 'postprocessing'

/** The composer pass of RGB Shift (rgb-shift.ts): draws its material over the picture the composer hands it. Off until there is something to draw. */
export class RgbShiftPass extends Pass {
  constructor(private readonly material: THREE.ShaderMaterial) {
    super('RgbShiftPass')
    this.fullscreenMaterial = material
    this.enabled = false
  }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget, outputBuffer: THREE.WebGLRenderTarget): void {
    this.material.uniforms.uPicture!.value = inputBuffer.texture
    renderer.setRenderTarget(this.renderToScreen ? null : outputBuffer)
    renderer.render(this.scene, this.camera)
  }
}
