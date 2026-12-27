import * as THREE from 'three'
import { Pass } from 'postprocessing'

/** Draws the stack as it is off a person into a target (LayerCompositor.renderBehind). */
export type DrawBehind = (target: THREE.WebGLRenderTarget) => void

/**
 * The composer pass of the people's outline effects (PersonOutlines): draws its material over the picture the composer hands it. Off until
 * there is something to draw. On a frame that wants it (`wantsBehind`, the Disperse) it first has the stack drawn as it is off a person,
 * into a target of its own that exists only once one was wanted. Without `drawBehind` that is the picture itself.
 */
export class OutlinePass extends Pass {
  wantsBehind = false
  private behind: THREE.WebGLRenderTarget | null = null

  constructor(private readonly material: THREE.ShaderMaterial, private readonly drawBehind?: DrawBehind) {
    super('PersonOutlinePass')
    this.fullscreenMaterial = material
    this.enabled = false
  }

  override render(renderer: THREE.WebGLRenderer, inputBuffer: THREE.WebGLRenderTarget, outputBuffer: THREE.WebGLRenderTarget): void {
    this.material.uniforms.uPicture!.value = inputBuffer.texture
    this.material.uniforms.uBehind!.value = inputBuffer.texture
    if (this.wantsBehind && this.drawBehind) {
      this.behind ??= new THREE.WebGLRenderTarget(inputBuffer.width, inputBuffer.height, { depthBuffer: false })
      if (this.behind.width !== inputBuffer.width || this.behind.height !== inputBuffer.height) this.behind.setSize(inputBuffer.width, inputBuffer.height)
      this.drawBehind(this.behind)
      this.material.uniforms.uBehind!.value = this.behind.texture
    }
    renderer.setRenderTarget(this.renderToScreen ? null : outputBuffer)
    renderer.render(this.scene, this.camera)
  }

  override dispose(): void {
    this.behind?.dispose()
    this.behind = null
    super.dispose()
  }
}
