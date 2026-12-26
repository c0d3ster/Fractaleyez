import type * as THREE from 'three'
import { Pass } from 'postprocessing'

/** The composer pass of the people's outline effects (PersonOutlines): draws its material over the picture the composer hands it. Off until there is something to draw. */
export class OutlinePass extends Pass {
  constructor(private readonly material: THREE.ShaderMaterial) {
    super('PersonOutlinePass')
    this.fullscreenMaterial = material
    this.enabled = false
  }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget, outputBuffer: THREE.WebGLRenderTarget): void {
    this.material.uniforms.uPicture!.value = inputBuffer.texture
    renderer.setRenderTarget(this.renderToScreen ? null : outputBuffer)
    renderer.render(this.scene, this.camera)
  }
}
