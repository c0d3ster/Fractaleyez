import * as THREE from 'three'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import type { PeopleConfigSection } from '../../config/configDefaults'
import { getDisplayedColor } from '../../config/displayedColor'
import { sampleLut } from '../../config/paletteLut'
import type { Mask } from '../person-mask/masks'
import { NO_OUTLINE, outlineDistance } from '../person-mask/outline-distance'
import { compileWithin } from './compile-scene'
import { stepOpacity } from './fade'
import { OutlineDisperse } from './outline-disperse'
import { Contours, energyShare, MAX_CONTOURS, outlineGlow, reachHeights } from './outline-motion'
import { DrawBehind, OutlinePass } from './outline-pass'
import { OutlineWave } from './outline-wave'
import { Crop, drawnAspect } from './video-crop'
import { outlineFragmentShader, outlineVertexShader } from './person-outlines.glsl'

/** The people in the Video layer's picture this frame, as the outline effects take them. */
export type OutlineFrame = {
  /** The mask's own values, as the composite reads them from its texture. */
  cells: Mask
  /** The camera's picture is drawn mirrored, a clip's is not. */
  isMirrored: boolean
  /** How far the people are faded in, 0 to 1. */
  strength: number
  /** When the frame the mask was made from came. A new time is a new mask. */
  arrivedAt: number
  /** The part of the picture that is on the screen. */
  crop: Crop
  /** How tall the shape is, as a share of the screen's height: the Disperse breaks up that much less of a small one. A whole screen without it. */
  extent?: number
}

/** The part of the people section the outline effects read. The logo section has the same settings under the same names. */
export type OutlineSettings = Pick<PeopleConfigSection, 'contours' | 'contoursDirection' | 'shockwave' | 'glow' | 'disperse' | 'reach'>

/** The screen the effects are drawn on. */
export type OutlineScreen = {
  /** Width over height. */
  aspect: number
  /** Its height in pixels. */
  height: number
  /** How long an effect takes to fade in or out. */
  crossfadeMs: number
  /** Whether the Color Shift effect is on: the Glow then takes another color of the palette on each beat. */
  colorShift?: boolean
}

// How far through the palette the Glow moves on a beat with Color Shift on: the golden ratio's share, so beats in a row are well apart
// and the colors do not come round again for a long while.
const GLOW_SHIFT = 0.381966

type Effect = 'contours' | 'shockwave' | 'glow' | 'disperse'
// Two aspects this close are the same picture: the crop's share of it is worked out anew each frame.
const SAME_ASPECT = 1e-6
const EFFECTS: readonly Effect[] = ['contours', 'shockwave', 'glow', 'disperse']

/**
 * The outline effects of the People tab (docs/prd/people-effects.md): Contours, Shockwave, Glow and Disperse. All of them read one thing, the distance
 * from the people's outline, made on the CPU once per new mask (outlineDistance) and kept in a small texture. One pass draws them over
 * the finished stack, before the kaleidoscope and the other effects, so those act on them too, and Video's opacity has no say in them.
 *
 * Each effect fades in and out over the crossfade time, and all fade out with nobody in the picture (the mask's own strength). Whoever
 * owns this makes it when an effect is first wanted and disposes it once none is and `isShowing` is false, so with everything off there
 * is no pass, no program and no texture. The program compiles ahead (`compileAsync`), and nothing shows until it has.
 */
export class PersonOutlines {
  readonly pass: OutlinePass
  private readonly material: THREE.ShaderMaterial
  // A triangle with only positions, as postprocessing draws a pass with, so the program compiled ahead is the one the pass uses.
  private readonly compileGeometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))
  private readonly compileCamera = new THREE.Camera()
  private readonly contours = new Contours()
  private readonly wave = new OutlineWave()
  private readonly disperse = new OutlineDisperse()
  private readonly levels: Record<Effect, number> = { contours: 0, shockwave: 0, glow: 0, disperse: 0 }
  private hasStartedCompile = false
  private isCompiled = false
  private field: THREE.DataTexture | null = null
  private distances: Float32Array | null = null
  private fieldOf: { data: Uint8Array; arrivedAt: number; aspect: number } | null = null
  private fieldCount = 0
  private strength = 0
  private extent = 1
  // How many beats the Glow has changed color on, while Color Shift is on.
  private glowStep = 0
  private reach = reachHeights(NaN)
  private readonly glowColor = new THREE.Vector3()

  /** `drawBehind` draws the stack as it is off a person, which the Disperse shows through the people. Without it they stay whole. */
  constructor(private readonly renderer: THREE.WebGLRenderer, drawBehind?: DrawBehind) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: outlineVertexShader,
      fragmentShader: outlineFragmentShader,
      uniforms: {
        uPicture: { value: null },
        uDistance: { value: null },
        uFieldSize: { value: new THREE.Vector2(1, 1) },
        uMaskMirrored: { value: false },
        uMaskCrop: { value: new THREE.Vector4(0, 0, 1, 1) },
        uAspect: { value: 1 },
        uPixel: { value: 0.001 },
        uLines: { value: Array.from({ length: MAX_CONTOURS }, () => new THREE.Vector3()) },
        uLineColors: { value: Array.from({ length: MAX_CONTOURS }, () => new THREE.Vector3()) },
        uLineCount: { value: 0 },
        uWave: { value: new THREE.Vector3() },
        uDisperse: { value: new THREE.Vector4() },
        uBehind: { value: null },
        uGlow: { value: new THREE.Vector4() },
      },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    })
    this.pass = new OutlinePass(this.material, drawBehind)
  }

  /** Whether an effect is there to draw, one that is fading out included. While it is, the people's mask stays in use. */
  isShowing = (): boolean => EFFECTS.some((effect) => this.levels[effect] > 0)

  /** How many times the distance was made: once per new mask, never per frame. */
  getFieldCount = (): number => this.fieldCount

  /**
   * Moves the effects on by one frame and sets up what the pass draws. `settings` is the people section, or null when there is nothing
   * to draw outlines on (Video off), and `frame` the people found, or null with no mask. Returns whether the pass has anything to draw.
   */
  step = (deltaMs: number, settings: OutlineSettings | null, frame: OutlineFrame | null, audio: AudioSnapshot, { aspect, height, crossfadeMs, colorShift = false }: OutlineScreen): boolean => {
    const wants = (effect: Effect): boolean => settings?.[effect].value === true
    if (EFFECTS.some(wants)) this.startCompile()
    const isOn = (effect: Effect): boolean => wants(effect) && this.isCompiled && frame !== null
    EFFECTS.forEach((effect) => {
      this.levels[effect] = stepOpacity(this.levels[effect], isOn(effect) ? 1 : 0, deltaMs, crossfadeMs)
    })
    if (settings) this.reach = reachHeights(settings.reach.value)
    if (frame) {
      this.strength = frame.strength
      this.extent = frame.extent ?? 1
      this.material.uniforms.uMaskMirrored!.value = frame.isMirrored
      const { x, y, width, height: cropHeight } = frame.crop
      this.material.uniforms.uMaskCrop!.value.set(x, y, width, cropHeight)
      // Only while something shows it: a mask that comes while every effect is off costs nothing.
      if (this.isShowing()) this.measure(frame, drawnAspect(aspect, frame.crop))
    }
    // A beat only starts something from an outline that is there. What is already out goes on either way.
    const isHeard = audio.beat.fresh && frame !== null && frame.strength > 0
    const heard = { loudness: energyShare(audio.beat.energy), level: energyShare(audio.energy), energy: energyShare((audio.energy + audio.energyAverage) / 2) }
    const direction = settings?.contoursDirection.value ?? 'out'
    // With Color Shift the Glow moves on through the palette on each beat, and is back at its first color without it.
    if (!colorShift) this.glowStep = 0
    else if (isHeard && isOn('glow')) this.glowStep++
    this.contours.step(deltaMs, { ...heard, isBeat: isHeard && isOn('contours') }, this.reach, direction)
    this.wave.step(deltaMs, { ...heard, isBeat: isHeard && isOn('shockwave') }, this.reach, direction)
    this.disperse.step(deltaMs, { ...heard, isBeat: isHeard && isOn('disperse') })
    if (this.levels.contours === 0) this.contours.clear()
    if (this.levels.disperse === 0) this.disperse.clear()
    if (this.levels.shockwave === 0) this.wave.clear()
    const { uniforms } = this.material
    uniforms.uAspect!.value = aspect
    uniforms.uPixel!.value = 1 / Math.max(1, height)
    const draws = this.field !== null && this.strength > 0
    const hasLines = this.setLines(draws ? this.levels.contours * this.strength : 0)
    const hasWave = this.setWave(draws ? this.levels.shockwave * this.strength : 0)
    const hasGlow = this.setGlow(draws ? this.levels.glow * this.strength : 0, audio)
    const hasFragments = this.setDisperse(draws ? this.levels.disperse * this.strength : 0)
    return hasLines || hasWave || hasGlow || hasFragments
  }

  dispose = (): void => {
    this.field?.dispose()
    this.field = null
    this.distances = null
    this.fieldOf = null
    this.contours.clear()
    this.wave.clear()
    this.disperse.clear()
    EFFECTS.forEach((effect) => {
      this.levels[effect] = 0
    })
    this.material.dispose()
    this.compileGeometry.dispose()
    this.pass.dispose()
  }

  /** Compiles the pass's program once, off the main thread. A compile that fails or never settles does not keep the effects off: it compiles on its first draw. */
  private startCompile = (): void => {
    if (this.hasStartedCompile) return
    this.hasStartedCompile = true
    const done = (): void => {
      this.isCompiled = true
    }
    try {
      const scene = new THREE.Scene()
      scene.add(new THREE.Mesh(this.compileGeometry, this.material))
      compileWithin(this.renderer.compileAsync(scene, this.compileCamera).then(() => undefined)).then(done, done)
    } catch {
      done()
    }
  }

  /** Makes the distance from this mask's outline, unless it is the one already made. `aspect` is the whole picture's as drawn, so moving the crop makes nothing new. */
  private measure = ({ cells, arrivedAt }: OutlineFrame, aspect: number): void => {
    const { data, width, height } = cells
    const made = this.fieldOf
    if (made && made.data === data && made.arrivedAt === arrivedAt && Math.abs(made.aspect - aspect) < SAME_ASPECT && this.field?.image.width === width && this.field.image.height === height) return
    this.fieldOf = { data, arrivedAt, aspect }
    this.fieldCount++
    this.distances = outlineDistance(cells, aspect, this.distances ?? undefined)
    if (this.field?.image.width !== width || this.field.image.height !== height) {
      this.field?.dispose()
      // Half floats: they are smoothed between cells on every GPU, and are finer than a screen pixel over the distances drawn.
      this.field = new THREE.DataTexture(new Uint16Array(width * height), width, height, THREE.RedFormat, THREE.HalfFloatType)
      this.field.minFilter = THREE.LinearFilter
      this.field.magFilter = THREE.LinearFilter
      this.material.uniforms.uDistance!.value = this.field
      this.material.uniforms.uFieldSize!.value.set(width, height)
    }
    const halves = this.field.image.data
    const { distances } = this
    if (!(halves instanceof Uint16Array)) return
    for (let index = 0; index < halves.length; index++) halves[index] = THREE.DataUtils.toHalfFloat(Math.max(-NO_OUTLINE, Math.min(NO_OUTLINE, distances[index] ?? NO_OUTLINE)))
    this.field.needsUpdate = true
  }

  /** A palette color as it shows now, at the Color section's saturation. */
  private colorAt = (position: number, into: THREE.Vector3, gain: number): void => {
    const { lut, phase, saturation } = getDisplayedColor()
    const [red, green, blue] = sampleLut(lut, phase + position)
    const gray = 0.299 * red + 0.587 * green + 0.114 * blue
    into.set(gray + (red - gray) * saturation, gray + (green - gray) * saturation, gray + (blue - gray) * saturation).multiplyScalar(gain)
  }

  private setLines = (level: number): boolean => {
    const { uLines, uLineColors, uLineCount } = this.material.uniforms
    const lines = level > 0 ? this.contours.draw(this.reach) : []
    const places: THREE.Vector3[] = uLines!.value
    const colors: THREE.Vector3[] = uLineColors!.value
    lines.forEach(({ offset, halfWidth, alpha, color }, index) => {
      places[index]?.set(offset, halfWidth, alpha * level)
      // Each line is one step further through the palette than the one before it.
      const into = colors[index]
      if (into) this.colorAt(color / MAX_CONTOURS, into, 1)
    })
    uLineCount!.value = Math.min(lines.length, MAX_CONTOURS)
    return lines.length > 0
  }

  private setWave = (level: number): boolean => {
    const wave = level > 0 ? this.wave.draw(this.reach) : null
    const into: THREE.Vector3 = this.material.uniforms.uWave!.value
    into.set(wave?.distance ?? 0, wave?.halfWidth ?? 0, (wave?.bend ?? 0) * level)
    return into.z !== 0
  }

  /** The people spread less far while the effect fades, so they are whole when it is gone. */
  private setDisperse = (level: number): boolean => {
    const thrown = level > 0 ? this.disperse.draw(this.reach, this.extent) : null
    const into: THREE.Vector4 = this.material.uniforms.uDisperse!.value
    into.set((thrown?.spread ?? 0) * level, thrown?.seed ?? 0, (thrown?.depth ?? 0) * level, thrown?.jagged ?? 0)
    this.pass.wantsBehind = into.x > 0
    return into.x > 0
  }

  private setGlow = (level: number, audio: AudioSnapshot): boolean => {
    const into: THREE.Vector4 = this.material.uniforms.uGlow!.value
    if (level <= 0) {
      into.set(0, 0, 0, 0)
      return false
    }
    const { intensity, width } = outlineGlow(audio.beat.value, energyShare(Math.max(audio.beat.energy, audio.energy)), this.reach)
    this.colorAt((this.glowStep * GLOW_SHIFT) % 1, this.glowColor, intensity * level)
    into.set(this.glowColor.x, this.glowColor.y, this.glowColor.z, width)
    return true
  }
}
