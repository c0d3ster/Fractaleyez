import * as THREE from 'three'

import type { PeopleTrail } from '../../config/configDefaults'
import { getDisplayedColor } from '../../config/displayedColor'
import { sampleLut } from '../../config/paletteLut'
import { compileScene, compileWithin } from './compile-scene'
import { stepOpacity } from './fade'
import { trailCutoutShader, trailLayerShader, trailOverShader, trailSmearShader, trailVertexShader } from './person-trail.glsl'
import { Crop, FULL_CROP } from './video-crop'
import { countExpired, ECHO_COUNT, echoAlpha, isCaptureDue, pickEchoes, smearDrop, smearDropShare, TRAIL_SIZE, trailLengthMs } from './trail-history'

/** The people in the Video layer's picture this frame, as the trail takes them. */
export type TrailFrame = {
  /** The frame the mask was made from, not mirrored. */
  picture: THREE.Texture
  mask: THREE.Texture
  /** The camera's picture is drawn mirrored, a clip's is not. */
  isMirrored: boolean
  /** How far the people are faded in, 0 to 1. */
  strength: number
  /** When that frame came. A new time is a new mask. */
  arrivedAt: number
  /** Names what the picture is from. A trail never carries over from one source to the next. */
  source: string
  /** The part of the picture that is on the screen. */
  crop: Crop
}

// How far a Color echo's own colors give way to its brightness in a palette color, and how much that is brightened to make up for it.
const TINT_AMOUNT = 0.85
const TINT_GAIN = 1.6
const NO_TINT = new THREE.Vector4(0, 0, 0, 0)

type Pass = { scene: THREE.Scene; material: THREE.ShaderMaterial }
type TrailLayer = { texture: THREE.Texture; alpha: number; tint: THREE.Vector4 }

// What is kept is premultiplied, so one picture goes over another as itself plus what its alpha leaves of the other.
const OVER = {
  transparent: true,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
} as const

/**
 * The trails the people in the Video layer's picture leave behind them (docs/prd/people-effects.md): Smear, a streak that fades out, and
 * Echoes and Color, six copies of the person each further back in time. It keeps past pictures of the person, cut out with their mask, at
 * a reduced size, one per new mask, and draws the trail from them into a picture of its own. The Video layer puts that over its picture,
 * behind the people in it now, and the compositor shows it off the layer's region too (Layer.getRegionSpill).
 *
 * The past pictures are of the whole picture, not of the part on the screen, so a crop that follows someone moves over their trail as it
 * does over the ground.
 *
 * Nothing exists on the GPU until a trail shows, and all of it is freed when the trail is off again. A trail fades in and out over the
 * crossfade time, fades out with nobody in the picture, and one kind fades out before the next fades in. Its programs compile ahead
 * (`compileAsync`), and it only starts to show once they have.
 */
export class PersonTrail {
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly geometry = new THREE.PlaneGeometry(2, 2)
  private readonly cutout: Pass
  private readonly smear: Pass
  private readonly layer: Pass
  private readonly over: Pass
  private readonly tints = Array.from({ length: ECHO_COUNT }, () => new THREE.Vector4())
  private readonly savedClearColor = new THREE.Color()
  private shown: PeopleTrail = 'off'
  private fade = 0
  private hasStartedCompile = false
  private isCompiled = false
  private isDrawn = false
  private opacity = 1
  private isSilhouette = false
  // Its own time, which only moves while a trail shows.
  private clock = 0
  private smearPendingMs = 0
  private source: string | null = null
  private lastArrival: number | null = null
  // The part of the picture on the screen, and which way round it is. Kept for when the people have left and the trail runs out.
  private crop = FULL_CROP
  private isMirrored = false
  // Past cutouts, oldest first, and the pictures of the ones that have aged out, to use again.
  private history: { target: THREE.WebGLRenderTarget; at: number }[] = []
  private pool: THREE.WebGLRenderTarget[] = []
  // The smear so far and the one being drawn from it, swapped each step, and the newest cutout that goes on it.
  private streak: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null
  private stamp: THREE.WebGLRenderTarget | null = null
  private hasStamp = false
  private out: THREE.WebGLRenderTarget | null = null

  /** `compileMore` is what else has to compile before a trail can show (the compositor's program for it). */
  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly compileMore?: () => Promise<void>) {
    this.cutout = this.makePass(trailCutoutShader, {
      uPicture: { value: null },
      uPersonMask: { value: null },
      uPersonStrength: { value: 0 },
      uMaskMirrored: { value: false },
      uMaskCrop: { value: new THREE.Vector4(0, 0, 1, 1) },
    })
    this.smear = this.makePass(trailSmearShader, {
      uPrevious: { value: null },
      uStamp: { value: null },
      uHasStamp: { value: false },
      uDrop: { value: 0 },
    })
    this.layer = this.makePass(trailLayerShader, { uMap: { value: null }, uAlpha: { value: 0 }, uTint: { value: NO_TINT }, uPart: { value: new THREE.Vector4(0, 0, 1, 1) }, uIsFlat: { value: false } }, OVER)
    this.over = this.makePass(trailOverShader, {
      uTrail: { value: null },
      uHasMask: { value: false },
      uPersonMask: { value: null },
      uPersonStrength: { value: 0 },
      uMaskMirrored: { value: false },
      uMaskCrop: { value: new THREE.Vector4(0, 0, 1, 1) },
    }, OVER)
  }

  /** Whether a trail is there to draw, one that is fading out included. While it is, the people's mask is in use. */
  isShowing = (): boolean => this.shown !== 'off'

  /** How many pictures it holds on the GPU. None while no trail shows. */
  getPictureCount = (): number =>
    this.history.length + this.pool.length + (this.streak?.length ?? 0) + (this.stamp ? 1 : 0) + (this.out ? 1 : 0)

  /**
   * Moves the fades on. Called once per frame, drawn or not, with the Trail that is set (`off` when there is nothing to draw it on) and
   * whether anyone is in the picture.
   */
  step = (deltaMs: number, wanted: PeopleTrail, hasPeople: boolean, crossfadeMs: number): void => {
    this.isDrawn = false
    if (wanted !== 'off') this.startCompile()
    const next = this.isCompiled ? wanted : 'off'
    if (this.shown === 'off') this.shown = next
    this.fade = stepOpacity(this.fade, this.shown === next && hasPeople ? 1 : 0, deltaMs, crossfadeMs)
    // One kind is gone before the next comes, and Off lets go of everything.
    if (this.fade === 0 && this.shown !== next) {
      this.free()
      this.shown = next
    }
    if (this.shown === 'off') return
    this.clock += deltaMs
    if (this.shown === 'smear') this.smearPendingMs += deltaMs
  }

  /**
   * Takes this frame's people into the trail and draws it. Returns whether there is a trail to show: not while it is faded out. `frame` is
   * null with nobody to cut out (no mask yet, or a picture it was not made from), and `lengthSeconds` is the Length as set. `opacity` is how
   * much of the picture the trail came from is on screen, so a change of clip takes the trail out with it.
   * With `isSilhouette` it is the people's flat shape, in the palette colors for Color and black for the others, not their picture.
   */
  draw = (frame: TrailFrame | null, lengthSeconds: number, opacity = 1, isSilhouette = false): boolean => {
    if (this.shown === 'off') return false
    this.isSilhouette = isSilhouette
    this.opacity = this.fade * opacity
    this.withState(() => {
      if (frame && frame.source !== this.source) {
        this.forget()
        this.source = frame.source
      }
      if (frame) {
        this.crop = frame.crop
        this.isMirrored = frame.isMirrored
      }
      const fresh = frame && frame.strength > 0 && frame.arrivedAt !== this.lastArrival ? frame : null
      if (fresh) this.lastArrival = fresh.arrivedAt
      const lengthMs = trailLengthMs(lengthSeconds)
      const layers = this.shown === 'smear' ? this.stepSmear(frame, fresh, lengthMs) : this.stepEchoes(fresh, lengthMs)
      if (this.opacity > 0) this.compose(layers)
    })
    this.isDrawn = this.opacity > 0
    return this.isDrawn
  }

  /** Puts the trail drawn this frame over the Video layer's picture in `target`, behind the people who are in it now. */
  drawOver = (target: THREE.WebGLRenderTarget, frame: TrailFrame | null): void => {
    if (!this.out) return
    const { uniforms } = this.over.material
    uniforms.uTrail!.value = this.out.texture
    uniforms.uHasMask!.value = frame !== null
    uniforms.uPersonMask!.value = frame?.mask ?? this.out.texture
    uniforms.uPersonStrength!.value = frame?.strength ?? 0
    uniforms.uMaskMirrored!.value = frame?.isMirrored ?? false
    const { x, y, width, height } = this.crop
    uniforms.uMaskCrop!.value.set(x, y, width, height)
    this.withState(() => this.drawTo(target, this.over))
  }

  /** Whether the trail has nothing to show of its own, a black silhouette, so where the people are cut out it is a hole like theirs. */
  isCutOut = (): boolean => this.isSilhouette && this.shown !== 'color'

  /** The trail drawn this frame: its alpha is where it shows. Null when there is none. */
  getTexture = (): THREE.Texture | null => (this.isDrawn ? this.out?.texture ?? null : null)

  dispose = (): void => {
    this.free()
    this.shown = 'off'
    this.fade = 0
    ;[this.cutout, this.smear, this.layer, this.over].forEach(({ material }) => material.dispose())
    this.geometry.dispose()
  }

  private makePass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, blending: Partial<THREE.ShaderMaterialParameters> = { blending: THREE.NoBlending }): Pass => {
    const material = new THREE.ShaderMaterial({ vertexShader: trailVertexShader, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...blending })
    const scene = new THREE.Scene()
    scene.add(new THREE.Mesh(this.geometry, material))
    return { scene, material }
  }

  /** Compiles every program a trail draws with, once, off the main thread. A compile that fails or never settles does not keep the trail off: it compiles on its first draw. */
  private startCompile = (): void => {
    if (this.hasStartedCompile) return
    this.hasStartedCompile = true
    const done = (): void => {
      this.isCompiled = true
    }
    try {
      const passes = [this.cutout, this.smear, this.layer, this.over].map(({ scene }) => compileScene(this.renderer, scene, this.camera))
      compileWithin(Promise.all([...passes, this.compileMore?.()]).then(() => undefined)).then(done, done)
    } catch {
      done()
    }
  }

  private makePicture = (): THREE.WebGLRenderTarget => {
    const target = new THREE.WebGLRenderTarget(TRAIL_SIZE.width, TRAIL_SIZE.height, { depthBuffer: false })
    this.renderer.setRenderTarget(target)
    this.renderer.clear()
    return target
  }

  /** Runs `draw` with the renderer set up for these passes (nothing cleared by itself, and cleared to nothing), and puts it back after. */
  private withState = (draw: () => void): void => {
    const { renderer } = this
    const autoClear = renderer.autoClear
    const clearAlpha = renderer.getClearAlpha()
    renderer.getClearColor(this.savedClearColor)
    renderer.autoClear = false
    renderer.setClearColor(0x000000, 0)
    try {
      draw()
    } finally {
      renderer.setClearColor(this.savedClearColor, clearAlpha)
      renderer.autoClear = autoClear
      renderer.setRenderTarget(null)
    }
  }

  private drawTo = (target: THREE.WebGLRenderTarget, { scene }: Pass): void => {
    this.renderer.setRenderTarget(target)
    this.renderer.render(scene, this.camera)
  }

  private cutOut = ({ picture, mask, isMirrored, strength }: TrailFrame, target: THREE.WebGLRenderTarget): void => {
    const { uniforms } = this.cutout.material
    uniforms.uPicture!.value = picture
    uniforms.uPersonMask!.value = mask
    uniforms.uPersonStrength!.value = strength
    uniforms.uMaskMirrored!.value = isMirrored
    this.drawTo(target, this.cutout)
  }

  /** The streak loses what the time since the last step takes from it, and the newest cutout goes on top. */
  private stepSmear = (frame: TrailFrame | null, fresh: TrailFrame | null, lengthMs: number): TrailLayer[] => {
    this.streak ??= [this.makePicture(), this.makePicture()]
    this.stamp ??= this.makePicture()
    if (fresh) {
      this.cutOut(fresh, this.stamp)
      this.hasStamp = true
    }
    // With nobody there the last cutout is not put back, so the streak runs out.
    if (!frame || frame.strength === 0) this.hasStamp = false
    const { levels, restMs } = smearDrop(this.smearPendingMs, lengthMs)
    this.smearPendingMs = restMs
    if (levels > 0 || fresh) {
      const [previous, next] = this.streak
      const { uniforms } = this.smear.material
      uniforms.uPrevious!.value = previous.texture
      uniforms.uStamp!.value = this.stamp.texture
      uniforms.uHasStamp!.value = this.hasStamp
      uniforms.uDrop!.value = smearDropShare(levels)
      this.drawTo(next, this.smear)
      this.streak = [next, previous]
    }
    return [{ texture: this.streak[0].texture, alpha: 1, tint: NO_TINT }]
  }

  /** Keeps the new cutout, lets the ones that have aged out go, and picks the six to show, furthest back first so the nearer ones cover them. */
  private stepEchoes = (fresh: TrailFrame | null, lengthMs: number): TrailLayer[] => {
    const newest = this.history[this.history.length - 1]
    if (fresh && isCaptureDue(newest?.at ?? null, this.clock)) {
      const target = this.pool.pop() ?? this.makePicture()
      this.cutOut(fresh, target)
      this.history.push({ target, at: this.clock })
    }
    const expired = countExpired(this.history.map(({ at }) => at), this.clock)
    this.pool.push(...this.history.splice(0, expired).map(({ target }) => target))
    const picks = pickEchoes(this.history.map(({ at }) => at), this.clock, lengthMs)
    const layers: TrailLayer[] = []
    for (let echo = picks.length - 1; echo >= 0; echo--) {
      const picked = this.history[picks[echo] ?? -1]
      if (picked) layers.push({ texture: picked.target.texture, alpha: echoAlpha(echo), tint: this.shown === 'color' ? this.tintOf(echo) : NO_TINT })
    }
    return layers
  }

  /** Each Color echo's color: a step further through the palette as it is shown now, at the Color section's saturation. */
  private tintOf = (echo: number): THREE.Vector4 => {
    const { lut, phase, saturation } = getDisplayedColor()
    const [red, green, blue] = sampleLut(lut, phase + echo / ECHO_COUNT)
    const gray = 0.299 * red + 0.587 * green + 0.114 * blue
    const channel = (value: number): number => (gray + (value - gray) * saturation) * TINT_GAIN
    return this.tints[echo]!.set(channel(red), channel(green), channel(blue), TINT_AMOUNT)
  }

  /** Draws the trail's pictures into one, at how far the trail is faded in and its picture is on screen. */
  private compose = (layers: readonly TrailLayer[]): void => {
    this.out ??= this.makePicture()
    this.renderer.setRenderTarget(this.out)
    this.renderer.clear()
    const { uniforms } = this.layer.material
    uniforms.uIsFlat!.value = this.isSilhouette
    // What is kept is mirrored already, so the part of it is counted from the other side.
    const { x, y, width, height } = this.crop
    uniforms.uPart!.value.set(this.isMirrored ? 1 - x - width : x, y, width, height)
    layers.forEach(({ texture, alpha, tint }) => {
      uniforms.uMap!.value = texture
      uniforms.uAlpha!.value = alpha * this.opacity
      uniforms.uTint!.value = tint
      this.renderer.render(this.layer.scene, this.camera)
    })
  }

  /** Empties the trail for a new source. The pictures stay, to be used again. */
  private forget = (): void => {
    this.pool.push(...this.history.splice(0).map(({ target }) => target))
    this.hasStamp = false
    this.lastArrival = null
    this.smearPendingMs = 0
    this.streak?.forEach((target) => {
      this.renderer.setRenderTarget(target)
      this.renderer.clear()
    })
  }

  /** Lets go of every picture. */
  private free = (): void => {
    ;[...this.history.map(({ target }) => target), ...this.pool, ...(this.streak ?? []), this.stamp, this.out].forEach((target) => target?.dispose())
    this.history = []
    this.pool = []
    this.streak = null
    this.stamp = null
    this.out = null
    this.hasStamp = false
    this.source = null
    this.lastArrival = null
    this.smearPendingMs = 0
    this.isDrawn = false
  }
}
