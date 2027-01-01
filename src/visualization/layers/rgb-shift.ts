import * as THREE from 'three'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'

import { compileWithin } from './compile-scene'
import { follow, followPeak, hitStrength } from './logo-bloom'
import { clamp01 } from './outline-motion'
import { userConfig } from '../../config/user.config'
import { outlineVertexShader } from './person-outlines.glsl'
import { RgbShiftPass } from './rgb-shift-pass'

// RGB Shift: between hits the picture is untouched. A hit throws a red, a green and a blue copy of it out in three directions a third of a
// turn apart that slowly turn together, by how hard the hit is and each color a little differently every time; they come back in quickly,
// fading as they do. The distance is in screen heights and grows toward the edges of the screen. Speed sets how quickly they come back and
// Rotation how the directions turn, so the effect keeps the pace of the visual. It is a pass of its own after the other effects, there
// only while the effect is on or fading out, so the kaleidoscope's mirrors, a shockwave and the glow get copies too.

/** How far the hardest hit throws the copies, at the middle distance from the center, in screen heights (19 pixels at 1080p). A softer hit throws them a share of this. */
export const RGB_SHIFT_BEAT = 0.018
/** The softest hit still throws the copies this share of the way, so every beat shows; the hardest throws them all the way. */
export const RGB_SHIFT_SOFTEST = 0.45
/** The copies are at full brightness while they are further out than this share of where their hit threw them, and fade out below it, so they are gone by the time they are back. */
export const RGB_SHIFT_FADE_BELOW = 0.5
/** Turning the effect on or off fades it in or out over this long, so it never snaps. */
export const RGB_SHIFT_FADE_MS = 250
/** The three directions take this long to turn once. */
export const RGB_SHIFT_TURN_MS = 14000
/** A hit throws the copies out over this long (about two thirds of the way). */
export const RGB_SHIFT_OUT_MS = 60
/** They come back in over this long (about two thirds of the way) at the default Speed: nearly gone within half a second, so the picture is sharp again before the next hit at most tempos. */
export const RGB_SHIFT_BACK_MS = 300
/** Speed changes the way back by at most this factor either way: half as long on a fast visual, twice as long on a still one. */
export const RGB_SHIFT_PACE_RANGE = 2
/** Each unit of Rotation away from its default turns the directions this much faster or slower. */
export const RGB_SHIFT_TURN_PER_ROTATION = 0.15
/** The directions turn at least this share of their own rate, and at most this many times it, whatever the Rotation. */
export const RGB_SHIFT_TURN_MIN = 0.7
export const RGB_SHIFT_TURN_MAX = 2.5
/** Each hit sends each color up to this share further or less far than the others. */
export const RGB_SHIFT_REACH_WOBBLE = 0.3
/** Each hit turns each color's direction up to this far off its third of a turn, in radians (about 23 degrees). */
export const RGB_SHIFT_TURN_WOBBLE = 0.4

/** One number per color: red, green, blue. */
export type PerColor = readonly [number, number, number]

export type RgbShiftState = {
  /** 0 with the effect off, 1 with it fully in. */
  level: number
  /** Where the red direction points before its wobble, in radians. */
  angle: number
  /** How far out the last hits have thrown the copies, 0 to 1. */
  spread: number
  /** What the spread is moving toward: where the last hit throws the copies until the spread gets there, then 0. */
  pull: number
  /** How far out the last hit threw or found the copies: what their fade on the way back is measured against. */
  top: number
  /** Each color's reach as a share of the spread, and where the last hit sent it. */
  reach: PerColor
  reachTo: PerColor
  /** Each color's turn off its direction, in radians, and where the last hit sent it. */
  turn: PerColor
  turnTo: PerColor
}

export const RGB_SHIFT_AT_REST: RgbShiftState = { level: 0, angle: 0, spread: 0, pull: 0, top: 0, reach: [1, 1, 1], reachTo: [1, 1, 1], turn: [0, 0, 0], turnTo: [0, 0, 0] }

/** How the rest of the visual paces the effect, so it moves with the visual's own energy. */
export type RgbShiftPace = {
  /** How long the copies take to come back in. */
  backMs: number
  /** The directions' turning rate as a multiple of their own, negative to turn the other way. */
  turn: number
}

export const RGB_SHIFT_OWN_PACE: RgbShiftPace = { backMs: RGB_SHIFT_BACK_MS, turn: 1 }

/**
 * The pace for a Speed and a Rotation as set. The copies come back in sooner on a faster visual (by the square root of Speed over its
 * default, so 4 times the Speed halves the time). The directions turn the way Rotation does and a little faster the faster it turns; both
 * are as before at the defaults.
 */
export const rgbShiftPace = (speed: number, rotation: number): RgbShiftPace => {
  const pace = Math.sqrt(Math.max(0, Number.isFinite(speed) ? speed : userConfig.speed_DEFAULT) / userConfig.speed_DEFAULT)
  const spin = Number.isFinite(rotation) ? rotation : userConfig.rotationSpeed_DEFAULT
  const rate = 1 + (Math.abs(spin) - userConfig.rotationSpeed_DEFAULT) * RGB_SHIFT_TURN_PER_ROTATION
  return {
    backMs: RGB_SHIFT_BACK_MS / Math.min(RGB_SHIFT_PACE_RANGE, Math.max(1 / RGB_SHIFT_PACE_RANGE, pace)),
    turn: (spin < 0 ? -1 : 1) * Math.min(RGB_SHIFT_TURN_MAX, Math.max(RGB_SHIFT_TURN_MIN, rate)),
  }
}

const TURN = Math.PI * 2

const perColor = (each: (index: number) => number): PerColor => [each(0), each(1), each(2)]

/**
 * The state one frame on. `hit` is the strength (0 to 1) of a beat that landed this frame, or null. A hit sends the spread out toward
 * where its strength throws it (RGB_SHIFT_SOFTEST at least) from wherever it is, so one that lands while the copies are coming back in sends them out again from there, and gives each color
 * a new reach and turn of its own (`random` returns 0 to 1), so no two hits look the same. `pace` is how the Speed and Rotation set it.
 */
export const stepRgbShift = (
  state: RgbShiftState, deltaMs: number, isOn: boolean, hit: number | null = null, random: () => number = Math.random, pace: RgbShiftPace = RGB_SHIFT_OWN_PACE,
): RgbShiftState => {
  const ms = Math.max(0, deltaMs)
  const fade = ms / RGB_SHIFT_FADE_MS
  const level = isOn ? Math.min(1, state.level + fade) : Math.max(0, state.level - fade)
  if (level === 0) return { ...RGB_SHIFT_AT_REST, angle: state.angle }
  const isHit = hit !== null && hit > 0
  const reachTo = isHit ? perColor(() => 1 + (random() * 2 - 1) * RGB_SHIFT_REACH_WOBBLE) : state.reachTo
  const turnTo = isHit ? perColor(() => (random() * 2 - 1) * RGB_SHIFT_TURN_WOBBLE) : state.turnTo
  const pull = isHit ? RGB_SHIFT_SOFTEST + (1 - RGB_SHIFT_SOFTEST) * clamp01(hit) : state.pull
  const spread = follow(state.spread, pull, ms, RGB_SHIFT_OUT_MS, pace.backMs)
  return {
    level,
    angle: (((state.angle + (ms / RGB_SHIFT_TURN_MS) * TURN * pace.turn) % TURN) + TURN) % TURN,
    spread,
    // Once the copies are nearly as far out as the hit sends them, they start back in.
    pull: spread >= pull * 0.95 ? 0 : pull,
    // A hit softer than where the copies already are still counts from there, so it brings them back to full brightness.
    top: isHit ? Math.max(pull, state.spread) : state.top,
    reach: perColor((index) => follow(state.reach[index]!, reachTo[index]!, ms, RGB_SHIFT_OUT_MS, RGB_SHIFT_OUT_MS)),
    reachTo,
    turn: perColor((index) => follow(state.turn[index]!, turnTo[index]!, ms, RGB_SHIFT_OUT_MS, RGB_SHIFT_OUT_MS)),
    turnTo,
  }
}

/** How far out the copies are, in screen heights, for a spread (0 with no hit, 1 at the hardest). */
export const rgbShiftAmount = (spread: number): number => RGB_SHIFT_BEAT * clamp01(spread)

/**
 * How bright the copies are, 0 to 1: nothing with no hit, so the picture is untouched between hits, and fading as they come back in. The
 * fade is measured against where their own hit threw them (`top`), not the furthest throw there is, so a soft hit's copies are as bright
 * as a hard one's, only closer in.
 */
export const rgbShiftStrength = (level: number, spread: number, top: number): number =>
  top <= 0 ? 0 : clamp01(level) * clamp01(spread / (top * RGB_SHIFT_FADE_BELOW))

const fragmentShader = /* glsl */ `
  uniform sampler2D uPicture;
  uniform float uAmount;
  uniform float uStrength;
  uniform float uAngle;
  uniform float uAspect;
  uniform vec3 uReach;
  uniform vec3 uTurn;
  varying vec2 vUv;

  const float THIRD_TURN = 2.0943951;

  vec2 heading(float angle) {
    return vec2(cos(angle), sin(angle));
  }

  void main() {
    // Half the distance at the center, growing to twice it near the corners, so the middle of the picture stays readable.
    float size = uAmount * (0.5 + 2.0 * length((vUv - 0.5) * vec2(uAspect, 1.0)));
    vec2 toUv = vec2(size / uAspect, size);
    float red = texture2D(uPicture, vUv - heading(uAngle + uTurn.r) * toUv * uReach.r).r;
    float green = texture2D(uPicture, vUv - heading(uAngle + THIRD_TURN + uTurn.g) * toUv * uReach.g).g;
    float blue = texture2D(uPicture, vUv - heading(uAngle + 2.0 * THIRD_TURN + uTurn.b) * toUv * uReach.b).b;
    // The picture itself stays where it is, sharp, and each color's copy only adds light where it reaches past it. With no hit the
    // copies have no strength, so the output is the picture exactly.
    vec4 picture = texture2D(uPicture, vUv);
    gl_FragColor = vec4(max(picture.rgb, vec3(red, green, blue) * uStrength), picture.a);
  }
`

/** The RGB Shift effect: its pass for the composer, and the state that moves it. */
export class RgbShift {
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { uPicture: { value: null }, uAmount: { value: 0 }, uStrength: { value: 0 }, uAngle: { value: 0 }, uAspect: { value: 1 }, uReach: { value: new THREE.Vector3(1, 1, 1) }, uTurn: { value: new THREE.Vector3() } },
    vertexShader: outlineVertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  readonly pass = new RgbShiftPass(this.material)
  private state: RgbShiftState = RGB_SHIFT_AT_REST
  // The loudest recent energy, which a hit's strength is measured against (as the logo's Reactive does).
  private energyPeak = 0
  private compiling: Promise<void> | null = null
  private isCompiled = false
  // A triangle with only positions, like the one the pass draws, so the program compiled ahead is the one the draw uses.
  private readonly compileGeometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  private readonly compileCamera = new THREE.Camera()

  constructor(private readonly renderer: THREE.WebGLRenderer) {}

  /** Whether the pass has anything to draw, a split that is fading out included. */
  isShowing = (): boolean => this.state.level > 0

  /**
   * Moves the effect one frame on and says whether its pass draws. Turned on before its program has compiled, it waits for it, so no
   * frame compiles a shader.
   */
  step = (deltaMs: number, isOn: boolean, audio: AudioSnapshot, aspect: number, pace: RgbShiftPace): boolean => {
    if (isOn) this.compile().catch(() => undefined)
    this.energyPeak = followPeak(this.energyPeak, audio.energy, audio.energyAverage, deltaMs)
    const hit = audio.beat.fresh ? hitStrength(audio.energy, audio.energyAverage, this.energyPeak) : null
    this.state = stepRgbShift(this.state, deltaMs, isOn && this.isCompiled, hit, Math.random, pace)
    const draws = this.isShowing()
    this.pass.enabled = draws
    if (!draws) return false
    const { uAmount, uStrength, uAngle, uAspect, uReach, uTurn } = this.material.uniforms
    uAmount!.value = rgbShiftAmount(this.state.spread)
    uStrength!.value = rgbShiftStrength(this.state.level, this.state.spread, this.state.top)
    uAngle!.value = this.state.angle
    uAspect!.value = aspect
    ;(uReach!.value as THREE.Vector3).fromArray(this.state.reach)
    ;(uTurn!.value as THREE.Vector3).fromArray(this.state.turn)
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
