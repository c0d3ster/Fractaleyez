import * as THREE from 'three'

import { compileWithin } from './compile-scene'
import { outlineVertexShader } from './person-outlines.glsl'
import { RgbShiftPass } from './rgb-shift-pass'

// RGB Shift: red, green and blue are each read a little off from where they are, in three directions a third of a turn apart that slowly
// turn together. The split is in screen heights, grows toward the edges of the screen and widens on a beat. It is a pass of its own after the
// other effects, there only while the effect is on or fading out, so the kaleidoscope's mirrors, a shockwave and the glow are split too.

/** How far apart the colors are with no beat, at the middle distance from the center, in screen heights (4 pixels at 1080p). */
export const RGB_SHIFT_STEADY = 0.004
/** How much further the loudest beat pulls them (15 pixels at 1080p). */
export const RGB_SHIFT_BEAT = 0.014
/** Turning the effect on or off fades the split in or out over this long, so it never snaps. */
export const RGB_SHIFT_FADE_MS = 250
/** The three directions take this long to turn once. */
export const RGB_SHIFT_TURN_MS = 14000

export type RgbShiftState = {
  /** 0 with the effect off, 1 with it fully in. */
  level: number
  /** Where the red direction points, in radians. */
  angle: number
}

/** The state one frame on: the level moves toward on or off, and the directions turn while anything shows. */
export const stepRgbShift = ({ level, angle }: RgbShiftState, deltaMs: number, isOn: boolean): RgbShiftState => {
  const step = Math.max(0, deltaMs) / RGB_SHIFT_FADE_MS
  const next = isOn ? Math.min(1, level + step) : Math.max(0, level - step)
  if (next === 0) return { level: 0, angle }
  return { level: next, angle: (angle + (Math.max(0, deltaMs) / RGB_SHIFT_TURN_MS) * Math.PI * 2) % (Math.PI * 2) }
}

/** The split in screen heights for a level and a beat (0 for none, 1 for the loudest). */
export const rgbShiftAmount = (level: number, beat: number): number =>
  level * (RGB_SHIFT_STEADY + RGB_SHIFT_BEAT * Math.max(0, Math.min(1, beat)))

const fragmentShader = /* glsl */ `
  uniform sampler2D uPicture;
  uniform float uAmount;
  uniform float uAngle;
  uniform float uAspect;
  varying vec2 vUv;

  const float THIRD_TURN = 2.0943951;

  vec2 heading(float angle) {
    return vec2(cos(angle), sin(angle));
  }

  void main() {
    // Half the split at the center, growing to twice it near the corners, so the middle of the picture stays readable.
    float size = uAmount * (0.5 + 2.0 * length((vUv - 0.5) * vec2(uAspect, 1.0)));
    vec2 toUv = vec2(size / uAspect, size);
    float red = texture2D(uPicture, vUv - heading(uAngle) * toUv).r;
    vec4 green = texture2D(uPicture, vUv - heading(uAngle + THIRD_TURN) * toUv);
    float blue = texture2D(uPicture, vUv - heading(uAngle + 2.0 * THIRD_TURN) * toUv).b;
    gl_FragColor = vec4(red, green.g, blue, green.a);
  }
`

/** The RGB Shift effect: its pass for the composer, and the state that moves it. */
export class RgbShift {
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { uPicture: { value: null }, uAmount: { value: 0 }, uAngle: { value: 0 }, uAspect: { value: 1 } },
    vertexShader: outlineVertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  readonly pass = new RgbShiftPass(this.material)
  private state: RgbShiftState = { level: 0, angle: 0 }
  private compiling: Promise<void> | null = null
  private isCompiled = false
  // A triangle with only positions, like the one the pass draws, so the program compiled ahead is the one the draw uses.
  private readonly compileGeometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  private readonly compileCamera = new THREE.Camera()

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  /** Whether the pass has anything to draw, a split that is fading out included. */
  isShowing = (): boolean => this.state.level > 0

  /**
   * Moves the effect one frame on and says whether its pass draws. `beat` is the beat's strength, 0 to 1. Turned on before its program
   * has compiled, it waits for it, so no frame compiles a shader.
   */
  step = (deltaMs: number, isOn: boolean, beat: number, aspect: number): boolean => {
    if (isOn) this.compile().catch(() => undefined)
    this.state = stepRgbShift(this.state, deltaMs, isOn && this.isCompiled)
    const draws = this.isShowing()
    this.pass.enabled = draws
    if (!draws) return false
    this.material.uniforms.uAmount!.value = rgbShiftAmount(this.state.level, beat)
    this.material.uniforms.uAngle!.value = this.state.angle
    this.material.uniforms.uAspect!.value = aspect
    return true
  }

  /** Compiles the pass's program off the main thread; a second call returns the same compile. A compile that fails or never settles does not keep the effect off: it compiles on its first draw. */
  compile = (): Promise<void> => {
    if (this.compiling) return this.compiling
    const done = (): void => {
      this.isCompiled = true
    }
    try {
      const scene = new THREE.Scene()
      scene.add(new THREE.Mesh(this.compileGeometry, this.material))
      this.compiling = compileWithin(this.renderer.compileAsync(scene, this.compileCamera).then(() => undefined)).then(done, done)
    } catch {
      done()
      this.compiling = Promise.resolve()
    }
    return this.compiling
  }

  /** Whether the program is ready to draw. */
  hasCompiled = (): boolean => this.isCompiled

  dispose = (): void => {
    this.material.dispose()
    this.compileGeometry.dispose()
    this.pass.dispose()
  }
}
