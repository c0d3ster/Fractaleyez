import * as THREE from 'three'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'

import { compileWithin } from './compile-scene'
import { follow, followPeak, hitStrength } from './logo-bloom'
import { clamp01 } from './outline-motion'
import { userConfig } from '../../config/user.config'
import { outlineVertexShader } from './person-outlines.glsl'
import { RgbShiftPass } from './rgb-shift-pass'

// RGB Shift: between hits the picture is untouched. A hit throws a red, a green and a blue copy of it out in three fixed directions a
// third of a turn apart (red up, green down and left, blue down and right), by how hard the hit is, further the louder the music and the faster the visual, each
// color a few degrees off every time; they come back in quickly, fading as they do. The distance is in screen heights and grows toward
// the edges of the screen. Speed also sets how quickly they come back, so the effect keeps the pace of the visual. It is a pass of its own
// after the other effects, there only while the effect is on or fading out, so the kaleidoscope's mirrors, a shockwave and the glow get
// copies too.

/** How far the hardest hit throws the copies in quiet music, at the middle distance from the center, in screen heights (19 pixels at 1080p). */
export const RGB_SHIFT_BEAT = 0.018
/** The softest hit throws the copies this share of that, a slight shift (4 pixels at 1080p); the hardest throws them all of it. */
export const RGB_SHIFT_SOFTEST = 0.2
/** Louder music throws every hit further: this much more per unit of the music's speed multiplier above 1, up to RGB_SHIFT_LOUDEST times as far. */
export const RGB_SHIFT_PER_MUSIC = 0.2
export const RGB_SHIFT_LOUDEST = 2
/** A faster visual throws them further too, by the same factor that shortens the way back, but a slow one never less than this share. */
export const RGB_SHIFT_SLOWEST_THROW = 0.7
/** Music and Speed together throw at most this many times as far (48 pixels at 1080p at the middle distance, for the hardest hit). */
export const RGB_SHIFT_FURTHEST = 2.5
/** The copies are at full brightness while they are further out than this share of where their hit threw them, and fade out below it, so they are gone by the time they are back. */
export const RGB_SHIFT_FADE_BELOW = 0.5
/** Turning the effect on or off fades it in or out over this long, so it never snaps. */
export const RGB_SHIFT_FADE_MS = 250
/** Where red's copy goes, in radians: straight up. Green's and blue's are a third of a turn on from it each. */
export const RGB_SHIFT_ANGLE = Math.PI / 2
/** A hit throws the copies out over this long (about two thirds of the way). */
export const RGB_SHIFT_OUT_MS = 30
/** They come back in over this long (about two thirds of the way) at the default Speed: nearly gone within half a second, so the picture is sharp again before the next hit at most tempos. */
export const RGB_SHIFT_BACK_MS = 250
/** Speed changes the way back by at most this factor either way: half as long on a fast visual, twice as long on a still one. */
export const RGB_SHIFT_PACE_RANGE = 2
/** Each hit sends each color up to this share further or less far than the others. */
export const RGB_SHIFT_REACH_WOBBLE = 0.12
/** Each hit turns each color's direction between this far and this far off its own, either way, in radians (5 and 15 degrees). */
export const RGB_SHIFT_TURN_WOBBLE_MIN = (5 * Math.PI) / 180
export const RGB_SHIFT_TURN_WOBBLE_MAX = (15 * Math.PI) / 180

/** One number per color: red, green, blue. */
export type PerColor = readonly [number, number, number]

export type RgbShiftState = {
  /** 0 with the effect off, 1 with it fully in. */
  level: number
  /** How far out the last hits have thrown the copies: 0 with none, 1 for the hardest hit in quiet music, up to RGB_SHIFT_FURTHEST in loud music on a fast visual. */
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

export const RGB_SHIFT_AT_REST: RgbShiftState = { level: 0, spread: 0, pull: 0, top: 0, reach: [1, 1, 1], reachTo: [1, 1, 1], turn: [0, 0, 0], turnTo: [0, 0, 0] }

/** How the rest of the visual and the music pace the effect, so it moves with their energy. */
export type RgbShiftPace = {
  /** How long the copies take to come back in. */
  backMs: number
  /** How many times as far a hit throws them, 1 in quiet music at the default Speed. */
  throwBy: number
}

export const RGB_SHIFT_OWN_PACE: RgbShiftPace = { backMs: RGB_SHIFT_BACK_MS, throwBy: 1 }

/**
 * The pace for a Speed as set and the music's speed multiplier (1 when quiet, `getMusicSpeedMultiplier`). The copies come back in sooner
 * on a faster visual (by the square root of Speed over its default, so 4 times the Speed halves the time) and are thrown further by the
 * same factor, and louder music throws them further again.
 */
export const rgbShiftPace = (speed: number, musicMultiplier: number): RgbShiftPace => {
  const pace = Math.sqrt(Math.max(0, Number.isFinite(speed) ? speed : userConfig.speed_DEFAULT) / userConfig.speed_DEFAULT)
  const music = Number.isFinite(musicMultiplier) ? Math.max(1, musicMultiplier) : 1
  const bySpeed = Math.min(RGB_SHIFT_PACE_RANGE, Math.max(RGB_SHIFT_SLOWEST_THROW, pace))
  const byMusic = Math.min(RGB_SHIFT_LOUDEST, 1 + (music - 1) * RGB_SHIFT_PER_MUSIC)
  return {
    backMs: RGB_SHIFT_BACK_MS / Math.min(RGB_SHIFT_PACE_RANGE, Math.max(1 / RGB_SHIFT_PACE_RANGE, pace)),
    throwBy: Math.min(RGB_SHIFT_FURTHEST, bySpeed * byMusic),
  }
}

const perColor = (each: (index: number) => number): PerColor => [each(0), each(1), each(2)]

/** A hit's turn for one color from a roll of 0 to 1: the lower half of the rolls turn it one way and the upper half the other, 5 to 15 degrees. */
const turnWobble = (roll: number): number => {
  const side = roll < 0.5 ? -1 : 1
  const share = roll < 0.5 ? roll * 2 : (roll - 0.5) * 2
  return side * (RGB_SHIFT_TURN_WOBBLE_MIN + (RGB_SHIFT_TURN_WOBBLE_MAX - RGB_SHIFT_TURN_WOBBLE_MIN) * share)
}

/**
 * The state one frame on. `hit` is the strength (0 to 1) of a beat that landed this frame, or null. A hit sends the spread out toward
 * where its strength and the music throw it (a slight shift for the softest, `pace.throwBy` times as far in loud music) from wherever it
 * is, so one that lands while the copies are coming back in sends them out again from there, and gives each color a new reach and turn
 * of its own (`random` returns 0 to 1), so no two hits look quite the same.
 */
export const stepRgbShift = (
  state: RgbShiftState, deltaMs: number, isOn: boolean, hit: number | null = null, random: () => number = Math.random, pace: RgbShiftPace = RGB_SHIFT_OWN_PACE,
): RgbShiftState => {
  const ms = Math.max(0, deltaMs)
  const fade = ms / RGB_SHIFT_FADE_MS
  const level = isOn ? Math.min(1, state.level + fade) : Math.max(0, state.level - fade)
  if (level === 0) return RGB_SHIFT_AT_REST
  const isHit = hit !== null && hit > 0
  const reachTo = isHit ? perColor(() => 1 + (random() * 2 - 1) * RGB_SHIFT_REACH_WOBBLE) : state.reachTo
  const turnTo = isHit ? perColor(() => turnWobble(random())) : state.turnTo
  const pull = isHit ? (RGB_SHIFT_SOFTEST + (1 - RGB_SHIFT_SOFTEST) * clamp01(hit)) * pace.throwBy : state.pull
  const spread = follow(state.spread, pull, ms, RGB_SHIFT_OUT_MS, pace.backMs)
  return {
    level,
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

/** How far out the copies are, in screen heights, for a spread (0 with no hit, 1 for the hardest in quiet music at the default Speed, more in loud music or on a faster visual). */
export const rgbShiftAmount = (spread: number): number => RGB_SHIFT_BEAT * Math.min(RGB_SHIFT_FURTHEST, Math.max(0, spread))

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
    uniforms: { uPicture: { value: null }, uAmount: { value: 0 }, uStrength: { value: 0 }, uAngle: { value: RGB_SHIFT_ANGLE }, uAspect: { value: 1 }, uReach: { value: new THREE.Vector3(1, 1, 1) }, uTurn: { value: new THREE.Vector3() } },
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
    const { uAmount, uStrength, uAspect, uReach, uTurn } = this.material.uniforms
    uAmount!.value = rgbShiftAmount(this.state.spread)
    uStrength!.value = rgbShiftStrength(this.state.level, this.state.spread, this.state.top)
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
