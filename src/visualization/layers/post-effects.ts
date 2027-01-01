import * as THREE from 'three'
import { BloomEffect, EffectComposer, EffectPass, KernelSize, Pass, RenderPass, ShockWaveEffect } from 'postprocessing'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import { CAMERA_STEER_SCREEN_FRACTION_PER_PAD_UNIT, getParticleCrossfadeDurationMs } from '../../config/visualizer.config'
import { perfProbe, startupTimeline } from '../perf'
import { compileWithin } from './compile-scene'
import { KaleidoscopeEffect } from './kaleidoscope-effect'
import type { DrawBehind } from './outline-pass'
import { OutlineFrame, OutlineSettings, PersonOutlines } from './person-outlines'
import { usesOutlines } from './plan'
import { RgbShift, rgbShiftPace } from './rgb-shift'
import { getMusicSpeedMultiplier } from '../music-speed'
import { autoMode } from '../../automode'
import { audioAnalysis } from '../../audio'

// The shockwave effect projects its position through a fixed camera at this distance and field of view,
// onto a plane at this depth (the camera's focus point depth).
const SHOCKWAVE_CAMERA_FOV = 60
const SHOCKWAVE_CAMERA_Z = 7
const SHOCKWAVE_PLANE_Z = -5
// Added to the Speed slider and beat terms so the wave never crawls at a low Speed.
// Auto's kaleidoscope change shows on a beat, so it morphs quickly: a slow crossfade started on the beat would finish between beats.
const AUTO_FOLD_MORPH_MS = 250
const SHOCKWAVE_BASE_SPEED = 0.05

/** postprocessing sets `active` while a wave is running (true from `explode()` until it has crossed `maxRadius`) but leaves it out of its type definitions. */
type RunningShockWave = ShockWaveEffect & { readonly active: boolean }

/** Times a pass's render call (CPU and GPU) under a name in the perf probe; a no-op while the probe is off. */
const timePass = (pass: Pass, name: string): void => {
  const render = pass.render.bind(pass)
  pass.render = (...args: Parameters<Pass['render']>): void => {
    perfProbe.begin(name, true)
    render(...args)
    perfProbe.end(name)
  }
}

/** Where the outline pass sits in the composer: right after the composite, so every regular effect acts on what it draws. */
export const OUTLINE_PASS_INDEX = 1

/** What the people's outline effects are drawn from this frame (PersonOutlines.step). */
export type OutlineInput = {
  /** The section with the outline effects' settings (people or logo), or null when there is nothing to draw outlines on (its layer off or out of the stack). */
  settings: OutlineSettings | null
  /** The people found, or null with no mask. */
  frame: OutlineFrame | null
}

/**
 * Bloom, shockwave and RGB Shift, run once over the compositor's output (not per layer) and drawn to the screen. The people's outline effects
 * (PersonOutlines) are a pass of their own between the two, there only while one of them is on.
 */
export class PostEffects {
  private readonly composer: EffectComposer
  // postprocessing 6.29's defaults, which the Glow was tuned with (6.30+ turned mipmap blur on and moved the threshold): the Kawase blur, whose
  // resolution the tier's bloomScale sets.
  private readonly bloomEffect = new BloomEffect({ mipmapBlur: false, luminanceThreshold: 0.9, luminanceSmoothing: 0.025, kernelSize: KernelSize.SMALL })
  private readonly kaleidoscopeEffect = new KaleidoscopeEffect()
  private readonly shockwaveEffect: RunningShockWave
  // Two passes over the same kaleidoscope and shockwave, one with bloom and one without; Glow picks which runs. A bloom held at
  // zero opacity still blurs the whole frame, so with Glow off it is not in the pass at all. The one not in use never renders, so it never compiles.
  private readonly glowPass: EffectPass
  private readonly plainPass: EffectPass
  // The shockwave's own world position (not the camera's focus point, which the camera looks at and so
  // always projects to screen center). Moved to the camera pointer before each explosion.
  private readonly shockwavePosition = new THREE.Vector3(0, 0, SHOCKWAVE_PLANE_Z)
  private readonly clock = new THREE.Clock()
  // The bloom's opacity when held (setGlowLevel), else null and it follows the beat.
  private glowLevel: number | null = null
  // The people's outline effects, made when one is first on and let go once none is and the last has faded out.
  private outlines: PersonOutlines | null = null
  // The logo's, the same effects around its shape, in a pass of their own after the people's.
  private logoOutlines: PersonOutlines | null = null
  private readonly bufferSize = new THREE.Vector2()
  // RGB Shift, a pass after the other effects that draws only while it is on or fading out.
  private readonly rgbShift: RgbShift

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
    private readonly getCameraPosition: () => { x: number; y: number },
    /** How far the center of the visual is moved on top of that, in -1..1 across and up (the People tab's Tunnel). */
    private readonly getCenterShift?: () => { x: number; y: number } | null,
    /** Draws the stack as it is off a person (LayerCompositor.renderBehind), for the people's Disperse. */
    private readonly drawBehind?: DrawBehind,
    /** Draws the stack without the logo (LayerCompositor.renderWithout), for the logo's Disperse. */
    private readonly drawBehindLogo?: DrawBehind,
  ) {
    // The composite is one full-screen quad, so the composer's buffers need no depth.
    this.composer = new EffectComposer(renderer, { depthBuffer: false })
    const compositePass = new RenderPass(scene, camera)
    this.composer.addPass(compositePass)

    const fakeCamera = new THREE.PerspectiveCamera(SHOCKWAVE_CAMERA_FOV, window.innerWidth / window.innerHeight)
    fakeCamera.position.z = SHOCKWAVE_CAMERA_Z

    const options = { waveSize: .15, speed: .5, amplitude: .2, maxRadius: 2 }
    // The library sets `active` at runtime, so the instance is the wider type (see RunningShockWave).
    this.shockwaveEffect = new ShockWaveEffect(fakeCamera, this.shockwavePosition, options) as RunningShockWave

    // Kaleidoscope goes first so the shockwave and bloom act on the folded image and repeat symmetrically.
    this.glowPass = new EffectPass(camera, this.kaleidoscopeEffect, this.shockwaveEffect, this.bloomEffect)
    this.plainPass = new EffectPass(camera, this.kaleidoscopeEffect, this.shockwaveEffect)
    this.glowPass.renderToScreen = true
    this.plainPass.renderToScreen = true
    this.plainPass.enabled = false
    this.composer.addPass(this.glowPass)
    this.composer.addPass(this.plainPass)
    this.rgbShift = new RgbShift(renderer)
    this.composer.addPass(this.rgbShift.pass)
    timePass(compositePass, 'post.composite')
    timePass(this.glowPass, 'post.effects')
    timePass(this.plainPass, 'post.effects')
  }

  // The Glow settings whose effect pass has compiled, and the compiles under way (see compile).
  private readonly compiledGlow = new Set<boolean>()
  private readonly compilingGlow = new Map<boolean, Promise<void>>()
  // A triangle to hang the effect materials on for compileAsync, with only a position attribute like postprocessing's own fullscreen
  // triangle: three keys a program on the geometry's attributes too (a PlaneGeometry's normals give another program, compiled again at the
  // first draw).
  private readonly compileQuad = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3))

  private syncGlow = (glow: boolean): void => {
    this.glowPass.enabled = glow
    this.plainPass.enabled = !glow
  }

  /** Holds the bloom at `level` (0 to 1) instead of the beat's, or follows the beat again with null. */
  setGlowLevel = (level: number | null): void => {
    this.glowLevel = level
  }

  // Fires the shockwave on demand (the S key), regardless of the audio, for testing and tuning.
  triggerShockwave = (): void => {
    this.aimShockwaveAtCameraPointer()
    this.shockwaveEffect.explode()
  }

  // Puts the shockwave's source where the Julia visualizer's is: shifted off screen center toward the camera
  // by the same small amount per pad unit (so a modest Camera Position stays near the middle, not
  // out in a corner). Screen y grows downward. The effect projects its position through a fixed camera at
  // z = 7 with a 60 degree field of view, so the matching world point on the shockwave's plane follows
  // from that frustum.
  private aimShockwaveAtCameraPointer = (): void => {
    const range = window.config.user.sway.value
    // Use where the camera has actually got to, not the pointer's target: the camera eases toward the pointer
    // (and stores y negated), and the Julia wave likewise uses its eased steering.
    const position = this.getCameraPosition()
    const padX = Math.max(-range, Math.min(range, position.x))
    const padY = Math.max(-range, Math.min(range, position.y))
    // Normalized device offset from center: the screen fraction shift times two (NDC spans -1 to 1).
    const normX = 2 * padX * CAMERA_STEER_SCREEN_FRACTION_PER_PAD_UNIT
    const normY = 2 * padY * CAMERA_STEER_SCREEN_FRACTION_PER_PAD_UNIT
    // Tunnel moves the center of the visual on top of the steering, and counts y up.
    const shift = this.getCenterShift?.()
    const halfHeight = Math.tan((SHOCKWAVE_CAMERA_FOV / 2) * Math.PI / 180) * (SHOCKWAVE_CAMERA_Z - SHOCKWAVE_PLANE_Z)
    const halfWidth = halfHeight * (window.innerWidth / window.innerHeight)
    this.shockwavePosition.set((normX + (shift?.x ?? 0)) * halfWidth, ((shift?.y ?? 0) - normY) * halfHeight, SHOCKWAVE_PLANE_Z)
  }

  /** Whether an outline effect is there to draw, one fading out included. Until it is gone the people's mask stays in use. */
  drawsOutlines = (): boolean => this.outlines?.isShowing() ?? false

  /** Whether the outline effects' pass exists. It does not with every one of them off. */
  hasOutlinePass = (): boolean => this.outlines !== null

  /** Whether one of the logo's outline effects is there to draw, one fading out included. Until it is gone the logo's mask stays in use. */
  drawsLogoOutlines = (): boolean => this.logoOutlines?.isShowing() ?? false

  /** Moves the people's outline effects on and says whether their pass draws this frame. The pass and all it holds exist only while one is on or fading out. */
  private stepOutlines = (deltaMs: number, audio: AudioSnapshot, input: OutlineInput): boolean => {
    const { outlines, draws } = this.stepOutlinesOf(this.outlines, deltaMs, audio, input, this.drawBehind, OUTLINE_PASS_INDEX)
    this.outlines = outlines
    return draws
  }

  /** The same for the logo's, whose pass comes right after the people's. */
  private stepLogoOutlines = (deltaMs: number, audio: AudioSnapshot, input: OutlineInput): boolean => {
    const { outlines, draws } = this.stepOutlinesOf(this.logoOutlines, deltaMs, audio, input, this.drawBehindLogo, OUTLINE_PASS_INDEX + (this.outlines ? 1 : 0))
    this.logoOutlines = outlines
    return draws
  }

  private stepOutlinesOf = (
    existing: PersonOutlines | null,
    deltaMs: number,
    audio: AudioSnapshot,
    { settings, frame }: OutlineInput,
    drawBehind: DrawBehind | undefined,
    passIndex: number,
  ): { outlines: PersonOutlines | null; draws: boolean } => {
    const isWanted = settings !== null && usesOutlines(settings)
    if (!existing && !isWanted) return { outlines: null, draws: false }
    const outlines = existing ?? new PersonOutlines(this.renderer, drawBehind)
    if (!existing) this.composer.addPass(outlines.pass, passIndex)
    const { x, y } = this.renderer.getDrawingBufferSize(this.bufferSize)
    const draws = outlines.step(deltaMs, settings, frame, audio, { aspect: x / Math.max(1, y), height: y, crossfadeMs: getParticleCrossfadeDurationMs(), colorShift: window.config.effects.colorShift.value })
    outlines.pass.enabled = draws
    if (isWanted || outlines.isShowing()) return { outlines, draws }
    this.composer.removePass(outlines.pass)
    outlines.dispose()
    return { outlines: null, draws: false }
  }

  /**
   * Beat-driven effect state, then renders the composite scene through the effects to the screen. `deltaMs` is the time since the last
   * frame, `outlines` what the people's outline effects are drawn from and `logoOutlines` what the logo's are.
   */
  render = (audio: AudioSnapshot, deltaMs = 0, outlines: OutlineInput = { settings: null, frame: null }, logoOutlines: OutlineInput = { settings: null, frame: null }): void => {
    const { kaleidoscope, kaleidoscopeCount, kaleidoscopeMode, kaleidoscopeSource } = window.config.effects
    const mode = Math.round(kaleidoscopeMode.value)
    // Auto, while it is on, decides the fold (on and how many wedges); the stored settings stay as they are. Mode and source are still the user's.
    const { sectionTracker, tempoTracker, drumHits, snareRoll } = audioAnalysis
    const section = sectionTracker.getState()
    const now = performance.now()
    // The snare's roll is read all the time (20 times a second), so the Beat HUD always shows it; Auto steers by it only in a buildup.
    const heard = snareRoll.tick(drumHits.getRollHits, tempoTracker.getPeriodMs(), now)
    const roll = section.section === 'buildup' ? heard : null
    const auto = autoMode.kaleidoscope(section, now, audio.beat.fresh, roll)
    const count = auto ? (auto.on ? auto.count : 1) : kaleidoscope.value ? Math.round(kaleidoscopeCount.value) : 1
    this.kaleidoscopeEffect.setFold(count, mode, kaleidoscopeSource.value, auto ? AUTO_FOLD_MORPH_MS : undefined)
    this.shockwaveEffect.speed =SHOCKWAVE_BASE_SPEED + (window.config.user.speed.value / 15) + audio.beat.value * 1.25
    const glow = window.config.effects.glow.value
    // The pass for the Glow setting draws once it has compiled; until then (a toggle before the background compile got to it) the other one
    // stands in, the glow pass with its bloom at zero for no glow, so the toggle shows a few frames late instead of freezing one.
    const drawGlow = this.compiledPass(glow)
    if (drawGlow !== null) this.syncGlow(drawGlow)
    if (drawGlow) this.bloomEffect.blendMode.opacity.value = glow ? this.glowLevel ?? audio.beat.value * audio.beat.energy : 0
    // The wave's source follows the camera while it is out (the effect re-projects its position every frame).
    this.aimShockwaveAtCameraPointer()
    // Which bands can set off a beat is chosen in the Frequency HUD and applied by the beat detector itself.
    if (audio.beat.fresh && window.config.effects.shockwave.value) this.triggerShockwave()
    // Auto marks the jump to the drop's big fold with a single wave, Shockwave on or off.
    else if (autoMode.dropShockwave()) this.triggerShockwave()
    // Read every frame, drawn through the composer or not: the clock hands out the time since its last read, and a morph or a wave that
    // starts after a long idle stretch must not get all of that time in its first frame and finish at once.
    const deltaTime = this.clock.getDelta()
    // Outlines are drawn by the composer, so a frame that has one cannot take the short way to the screen.
    const drawPeopleOutlines = this.stepOutlines(deltaMs, audio, outlines)
    const drawOutlines = this.stepLogoOutlines(deltaMs, audio, logoOutlines) || drawPeopleOutlines
    const { x: bufferWidth, y: bufferHeight } = this.renderer.getDrawingBufferSize(this.bufferSize)
    const drawRgbShift = this.rgbShift.step(
      deltaMs, window.config.effects.rgbShift.value, audio, bufferWidth / Math.max(1, bufferHeight),
      rgbShiftPace(window.config.user.speed.value, getMusicSpeedMultiplier(audio)),
    )
    // The last pass that draws is the one that draws to the screen.
    this.glowPass.renderToScreen = !drawRgbShift
    this.plainPass.renderToScreen = !drawRgbShift
    this.rgbShift.pass.renderToScreen = drawRgbShift
    if (drawGlow === null || (!drawGlow && this.isIdle() && !drawOutlines && !drawRgbShift)) this.drawCompositeDirect()
    else this.composer.render(deltaTime)
  }

  /** The Glow setting to draw with: `glow` once its pass has compiled, else the other if that one has, else null (starting the compile either way). */
  private compiledPass = (glow: boolean): boolean | null => {
    if (this.compiledGlow.has(glow)) return glow
    this.compile(glow).catch(() => undefined)
    return this.compiledGlow.has(!glow) ? !glow : null
  }

  /** With nothing to add, the effect pass would copy the composite to the screen unchanged, at the cost of a second full-screen pass and its buffer. */
  private isIdle = (): boolean => this.kaleidoscopeEffect.isIdle() && !this.shockwaveEffect.active

  private drawCompositeDirect = (): void => {
    perfProbe.begin('post.composite', true)
    this.renderer.setRenderTarget(null)
    this.renderer.render(this.scene, this.camera)
    perfProbe.end('post.composite')
  }

  /**
   * Compiles the effect pass for a Glow setting without holding up a frame (compileAsync): the pass's own material and, with Glow, the
   * bloom's luminance, blur and copy materials. Resolves once they are linked; a second call returns the same compile.
   */
  compile = (glow: boolean): Promise<void> => {
    const running = this.compilingGlow.get(glow)
    if (running) return running
    const pass = glow ? this.glowPass : this.plainPass
    pass.recompile()
    const { luminancePass, blurPass } = this.bloomEffect
    // The blur's last step draws with a copy material its type definitions leave out.
    const copy = 'copyMaterial' in blurPass && blurPass.copyMaterial instanceof THREE.Material ? [blurPass.copyMaterial] : []
    const materials = glow ? [pass.fullscreenMaterial, luminancePass.fullscreenMaterial, blurPass.blurMaterial, ...copy] : [pass.fullscreenMaterial]
    const scene = new THREE.Scene()
    materials.forEach((material) => scene.add(new THREE.Mesh(this.compileQuad, material)))
    const compiling = startupTimeline
      .span(`effects-glow:${glow ? 'on' : 'off'}`, () => compileWithin(this.renderer.compileAsync(scene, this.camera).then(() => undefined)))
      .then(() => {
        this.compiledGlow.add(glow)
      })
      .catch((error: unknown) => {
        // Not cached, so a later call tries again.
        this.compilingGlow.delete(glow)
        throw error
      })
    this.compilingGlow.set(glow, compiling)
    return compiling
  }

  /** Compiles the effect pass for the Glow setting not compiled yet, the one in use first, then RGB Shift's pass; resolves false once all are ready. */
  warmNext = async (): Promise<boolean> => {
    const glow = window.config.effects.glow.value
    const next = [glow, !glow].find((withGlow) => !this.compiledGlow.has(withGlow))
    if (next === undefined) {
      if (!this.rgbShift.hasCompiled()) await this.rgbShift.compile()
      return false
    }
    try {
      await this.compile(next)
    } catch {
      return false
    }
    return true
  }

  /** The glow's blur runs at this fraction of the screen size. */
  setBloomScale = (scale: number): void => {
    this.bloomEffect.resolution.scale = scale
  }

  resize = (width: number, height: number): void => {
    this.composer.setSize(width, height)
  }

  dispose = (): void => {
    this.outlines?.dispose()
    this.outlines = null
    this.logoOutlines?.dispose()
    this.logoOutlines = null
    this.rgbShift.dispose()
    this.composer.dispose()
    this.compileQuad.dispose()
  }
}
