import * as THREE from 'three'

import type { Mask } from '../person-mask/masks'

/** The mask's height in cells. Its width follows the screen's shape. About what the people's masks have, so the outline effects cost the same. */
export const LOGO_MASK_HEIGHT = 120
const LOGO_MASK_MAX_WIDTH = 320
/** How much the logo's coverage is multiplied by for a mask that counts what is faint: a copy fading out is part of the shape until about a twentieth of it is left. */
export const FAINT_GAIN = 10
// Each cell of the mask is the average of this many reads across and down of the logo's picture, so a thin stroke is not stepped over.
const TAPS = 4

/** The logo's shape as the outline effects read it. */
export type LogoShape = {
  cells: Mask
  /** When it was read. A new time is a new mask. */
  arrivedAt: number
  /** How tall the logo is, as a share of the screen's height, 0 with nothing drawn. */
  extent: number
}

/**
 * A mask from the pixels read back from the small target: how much of each cell the logo covers (its alpha), first row at the top as the
 * people's masks are, where the pixels come bottom row first. With it, how tall what is drawn is, as a share of the whole height.
 */
export const maskFromPixels = (pixels: Uint8Array, width: number, height: number): { cells: Mask; extent: number } => {
  const data = new Uint8Array(width * height)
  let top = height
  let bottom = -1
  for (let row = 0; row < height; row++) {
    const from = (height - 1 - row) * width * 4
    let any = false
    for (let column = 0; column < width; column++) {
      const alpha = pixels[from + column * 4 + 3] ?? 0
      data[row * width + column] = alpha
      any ||= alpha >= 128
    }
    if (!any) continue
    top = Math.min(top, row)
    bottom = row
  }
  return { cells: { data, width, height }, extent: bottom < top ? 0 : (bottom - top + 1) / height }
}

const fragmentShader = /* glsl */ `
  precision highp float;

  uniform sampler2D uLogo;
  uniform vec2 uCell;
  uniform float uGain;
  varying vec2 vUv;

  void main() {
    float alpha = 0.0;
    for (int y = 0; y < ${TAPS}; y++) {
      for (int x = 0; x < ${TAPS}; x++) {
        alpha += texture2D(uLogo, vUv + (vec2(float(x), float(y)) + 0.5 - ${(TAPS / 2).toFixed(1)}) * uCell / ${TAPS.toFixed(1)}).a;
      }
    }
    gl_FragColor = vec4(0.0, 0.0, 0.0, min(alpha / ${(TAPS * TAPS).toFixed(1)} * uGain, 1.0));
  }
`

/**
 * The logo's shape for its outline effects (PersonOutlines), which read a coarse mask as they do of people. Each frame one is wanted, the
 * logo's own picture (its layer's target, every Type and copy as drawn) is shrunk to a small target and read back without waiting for it
 * (`readRenderTargetPixelsAsync`), so the mask is a frame or two behind the logo and no frame stalls on it. One read is under way at a
 * time. It holds nothing until a mask is first wanted, and a renderer that cannot read back this way gives no mask.
 */
export class LogoMask {
  private target: THREE.WebGLRenderTarget | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene | null = null
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private pixels: Uint8Array | null = null
  private isReading = false
  private newest: LogoShape | null = null
  private readonly bufferSize = new THREE.Vector2()

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  /**
   * The newest mask of `logo`, the logo layer's picture, starting the next read. Null with no picture, and until the first read is in.
   * With `countsFaint` a part that is fading out stays in the shape until it is nearly gone, where otherwise it leaves at half: for the
   * Zoom, whose largest copy then keeps the outline until it has faded away, and the next one takes it over.
   */
  step = (logo: THREE.Texture | null, countsFaint = false): LogoShape | null => {
    if (!logo || typeof this.renderer.readRenderTargetPixelsAsync !== 'function') {
      this.newest = null
      return null
    }
    if (!this.isReading) this.read(logo, countsFaint ? FAINT_GAIN : 1)
    return this.newest
  }

  dispose = (): void => {
    this.target?.dispose()
    this.material?.dispose()
    this.scene?.children.forEach((child) => (child as THREE.Mesh).geometry.dispose())
    this.target = null
    this.material = null
    this.scene = null
    this.pixels = null
    this.newest = null
  }

  private read = (logo: THREE.Texture, gain: number): void => {
    const { x, y } = this.renderer.getDrawingBufferSize(this.bufferSize)
    const height = LOGO_MASK_HEIGHT
    const width = Math.max(1, Math.min(LOGO_MASK_MAX_WIDTH, Math.round((height * x) / Math.max(1, y))))
    this.target ??= new THREE.WebGLRenderTarget(width, height, { depthBuffer: false })
    if (this.target.width !== width) this.target.setSize(width, height)
    if (!this.material || !this.scene) {
      this.material = new THREE.ShaderMaterial({
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader,
        uniforms: { uLogo: { value: null }, uCell: { value: new THREE.Vector2() }, uGain: { value: 1 } },
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
      })
      this.scene = new THREE.Scene()
      this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material))
    }
    this.material.uniforms.uLogo!.value = logo
    this.material.uniforms.uCell!.value.set(1 / width, 1 / height)
    this.material.uniforms.uGain!.value = gain
    this.renderer.setRenderTarget(this.target)
    this.renderer.render(this.scene, this.camera)
    this.renderer.setRenderTarget(null)
    if (this.pixels?.length !== width * height * 4) this.pixels = new Uint8Array(width * height * 4)
    const pixels = this.pixels
    this.isReading = true
    const done = (): void => {
      this.isReading = false
    }
    this.renderer.readRenderTargetPixelsAsync(this.target, 0, 0, width, height, pixels).then(() => {
      // Let go of while the read was under way.
      if (this.pixels !== pixels) return
      this.newest = { ...maskFromPixels(pixels, width, height), arrivedAt: performance.now() }
    }, () => undefined).then(done, done)
  }
}
