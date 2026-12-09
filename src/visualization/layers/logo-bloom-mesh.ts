import * as THREE from 'three'

import { QUALITY_PROFILES } from '../../config/quality.config'
import { BLOOM_STRIDE } from './logo-bloom'
import { copyMatrix } from './logo-spiral'

/** Room for the biggest bloom any Quality tier allows. */
export const BLOOM_CAPACITY = Math.max(...Object.values(QUALITY_PROFILES).map(({ logoBloomCopies }) => logoBloomCopies))

/**
 * The logo's Bloom on screen: one instanced quad per copy on the logo's own texture, flat (no walls), in the logo group's unit space. Drawn
 * in instance order with no depth test, so the layout's order (smallest first, the root last) puts bigger copies on top. Each copy carries
 * its own fade (`instanceAlpha`); the material's opacity fades the whole bloom in and out.
 */
export class LogoBloomMesh {
  readonly material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, forceSinglePass: true })
  readonly mesh: THREE.InstancedMesh
  private readonly alphas = new THREE.InstancedBufferAttribute(new Float32Array(BLOOM_CAPACITY), 1)
  private readonly matrix = new THREE.Matrix4()

  constructor(plane: THREE.PlaneGeometry) {
    // Its own geometry object sharing the plane's buffers, so the per-copy fade is an attribute of the bloom alone.
    const geometry = new THREE.BufferGeometry()
    geometry.setIndex(plane.getIndex())
    Object.entries(plane.attributes).forEach(([name, attribute]) => geometry.setAttribute(name, attribute))
    this.alphas.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('instanceAlpha', this.alphas)
    this.mesh = new THREE.InstancedMesh(geometry, this.material, BLOOM_CAPACITY)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    // The copies reach well past the plane's own bounds.
    this.mesh.frustumCulled = false
    this.mesh.count = 0
    this.mesh.visible = false
    this.material.onBeforeCompile = (shader): void => {
      shader.vertexShader = `attribute float instanceAlpha;\nvarying float vInstanceAlpha;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInstanceAlpha = instanceAlpha;')
      shader.fragmentShader = `varying float vInstanceAlpha;\n${shader.fragmentShader}`
        .replace('#include <alphamap_fragment>', '#include <alphamap_fragment>\ndiffuseColor.a *= vInstanceAlpha;')
    }
    this.material.customProgramCacheKey = (): string => 'logo-bloom'
  }

  /** Whether the bloom draws this frame. */
  get isShown(): boolean {
    return this.mesh.visible
  }

  setMap = (map: THREE.Texture | null): void => {
    this.material.map = map
    this.material.needsUpdate = true
  }

  /**
   * Places `count` copies from `layout` (logo-bloom.ts, height units, y up), the whole bloom turned `roll` radians clockwise about the
   * logo's middle. The logo group scales x by the image's `aspect`, so each copy's matrix is built in the image's own proportions.
   */
  update = (layout: Float32Array, count: number, aspect: number, roll: number, opacity: number): void => {
    const shown = Math.min(count, BLOOM_CAPACITY)
    this.mesh.visible = opacity > 0 && shown > 0
    this.material.opacity = opacity
    if (!this.mesh.visible) return
    const cos = Math.cos(roll)
    const sin = Math.sin(roll)
    for (let i = 0; i < shown; i++) {
      const o = i * BLOOM_STRIDE
      const x = layout[o]!
      const y = layout[o + 1]!
      // Clockwise in the y-up plane.
      const tx = x * cos + y * sin
      const ty = -x * sin + y * cos
      const elements = copyMatrix(layout[o + 2]!, layout[o + 3]! + roll, aspect, 0, 0)
      elements[12] = tx / aspect
      elements[13] = ty
      this.matrix.fromArray(elements)
      this.mesh.setMatrixAt(i, this.matrix)
      this.alphas.setX(i, layout[o + 4]!)
    }
    this.mesh.count = shown
    this.mesh.instanceMatrix.clearUpdateRanges()
    this.mesh.instanceMatrix.addUpdateRange(0, shown * 16)
    this.mesh.instanceMatrix.needsUpdate = true
    this.alphas.clearUpdateRanges()
    this.alphas.addUpdateRange(0, shown)
    this.alphas.needsUpdate = true
  }

  dispose = (): void => {
    this.material.dispose()
    this.mesh.geometry.dispose()
  }
}
