import * as THREE from 'three'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import { LayerId, LayersConfigSection } from '../../config/configDefaults'
import { BLEND_CODES, compositeFragmentShader, compositeSpillFragmentShader, compositeVertexShader, MAX_COMPOSITE_LAYERS, regionWeights } from './composite.glsl'
import { compileScene } from './compile-scene'
import { Layer } from './layer'
import { getParticleCrossfadeDurationMs } from '../../config/visualizer.config'
import { SUPERSAMPLE_MAX_SIDE_PX } from '../../config/quality.config'
import { stepOpacity } from './fade'
import { perfProbe } from '../perf'
import type { PeopleView } from '../person-mask'
import { planLayers, targetOpacity, usesRegions } from './plan'
import { RegionFade } from './region-fade'
import { Crop, FULL_CROP } from './video-crop'

type MaskView = Pick<PeopleView, 'mask' | 'strength' | 'clip'> & {
  /** The part of the picture the mask was made from that is on the screen. */
  crop: Crop
}

export type LayerCompositorOptions = {
  /** Per-layer render target scale against the drawing buffer (default 1). Soft layers can go below 1. */
  resolutionScale?: Partial<Record<LayerId, number>>
  /**
   * Whether a layer has joined yet (see LayerJoin): one that has not is skipped like an inactive one. With it, a layer seen for the first
   * time fades in from black instead of starting at full opacity, since the layers come in one by one.
   */
  isJoined?: (key: LayerId) => boolean
  /** Where the people are and how far they are faded in, or null when unknown: every region then draws as Everywhere. Asked only on frames that draw a layer with a region. */
  getPersonMask?: () => MaskView | null
  /** Whether the mask is on its way. A layer with a region that is not on screen yet waits for it, or it would come in as Everywhere and then lose what should not show. */
  isMaskStarting?: () => boolean
  /** Whether nobody can see the picture now (the loading screen covers it), so regions switch at once instead of fading. */
  isCovered?: () => boolean
}

/** One layer's Layer.getRegionSpill this frame, and how the regions take it. */
type Spill = { texture: THREE.Texture; slot: number; isMasking: boolean; isCutOut: boolean }

/**
 * Draws each planned layer into its own render target, then composites them to the screen in one pass. Targets are
 * created on a layer's first visible frame and kept, so a layer that never shows never allocates one. The composite
 * pass is a scene of its own (getScene/getCamera) so post effects can take it as their input instead of the screen.
 */
export class LayerCompositor {
  private readonly targets = new Map<LayerId, THREE.WebGLRenderTarget>()
  private readonly resolutionScale: Partial<Record<LayerId, number>>
  private readonly isJoined: ((key: LayerId) => boolean) | undefined
  private readonly getPersonMask: LayerCompositorOptions['getPersonMask']
  private readonly isMaskStarting: () => boolean
  private readonly isCovered: () => boolean
  private readonly effectiveOpacity: Partial<Record<LayerId, number>> = {}
  // Each layer's meta when it was last on: a preset without the layer resets its blend mode and region while it is still fading out.
  private readonly lastOnMeta: Partial<LayersConfigSection['meta']> = {}
  private readonly wasActive: Partial<Record<LayerId, boolean>> = {}
  private readonly blank: THREE.DataTexture
  private drewRegions = false
  private readonly regionFade = new RegionFade()
  // The last mask drawn with, so the layers can fade back to Everywhere when it is lost.
  private lastPeople: MaskView | null = null
  // The layers drawn this frame, by their slot in the composite.
  private drawnKeys: LayerId[] = []
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly material: THREE.ShaderMaterial
  // The composite that also shows one layer's spill (Layer.getRegionSpill). Made when one is first asked for (compileSpill), used only on
  // frames that have one, so every other frame draws with the same program as before.
  private spillMaterial: THREE.ShaderMaterial | null = null
  private spillCompile: Promise<void> | null = null
  private readonly quad: THREE.Mesh

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly layers: ReadonlyMap<LayerId, Layer>,
    options: LayerCompositorOptions = {},
  ) {
    this.resolutionScale = { ...options.resolutionScale }
    this.isJoined = options.isJoined
    this.getPersonMask = options.getPersonMask
    this.isMaskStarting = options.isMaskStarting ?? (() => false)
    this.isCovered = options.isCovered ?? (() => false)
    this.blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    this.blank.needsUpdate = true
    const uniforms: Record<string, THREE.IUniform> = {
      uOpacity: { value: new Array<number>(MAX_COMPOSITE_LAYERS).fill(0) },
      uBlend: { value: new Array<number>(MAX_COMPOSITE_LAYERS).fill(BLEND_CODES.mask) },
      uRegion: { value: Array.from({ length: MAX_COMPOSITE_LAYERS }, () => new THREE.Vector2(...regionWeights('everywhere', false))) },
      uPersonMask: { value: this.blank },
      uPersonStrength: { value: 0 },
      uHasMask: { value: false },
      uMaskMirrored: { value: true },
      uMaskCrop: { value: new THREE.Vector4(0, 0, 1, 1) },
      uCount: { value: 0 },
    }
    for (let i = 0; i < MAX_COMPOSITE_LAYERS; i++) uniforms[`uLayer${i}`] = { value: this.blank }
    this.material = new THREE.ShaderMaterial({
      vertexShader: compositeVertexShader,
      fragmentShader: compositeFragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
    })
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material)
    this.scene.add(this.quad)
  }

  getScene = (): THREE.Scene => this.scene

  /**
   * Compiles the composite that shows a layer's spill, without holding up a frame. A layer that is about to have one asks for this first
   * and waits; until it has resolved a spill is not drawn, so its first frame compiles nothing.
   */
  compileSpill = (): Promise<void> => {
    if (this.spillCompile) return this.spillCompile
    const material = new THREE.ShaderMaterial({
      vertexShader: compositeVertexShader,
      fragmentShader: compositeSpillFragmentShader,
      // The same uniform objects, so what a frame sets on one is set on both.
      uniforms: { ...this.material.uniforms, uSpill: { value: this.blank }, uSpillSlot: { value: -1 }, uSpillMasks: { value: true }, uSpillCutOut: { value: false } },
      depthTest: false,
      depthWrite: false,
    })
    const scene = new THREE.Scene()
    scene.add(new THREE.Mesh(this.quad.geometry, material))
    const done = (): void => {
      this.spillMaterial = material
    }
    this.spillCompile = compileScene(this.renderer, scene, this.camera).then(done, done)
    return this.spillCompile
  }

  getCamera = (): THREE.OrthographicCamera => this.camera

  /** Whether the last frame had a layer with a region in it, one fading out or fading back to Everywhere included. */
  drawsRegions = (): boolean => this.drewRegions

  /** Draws every planned layer into its target and points the composite pass at them. `order` (back to front) may hold layers that left the stack, which fade out. */
  renderLayers = (deltaTime: number, audio: AudioSnapshot, order: readonly LayerId[], meta: LayersConfigSection['meta']): void => {
    perfProbe.begin('layers.plan')
    const opacitiesNow = this.stepOpacities(deltaTime, order, meta)
    const planned = planLayers(order, this.withLeavingMeta(order, meta), opacitiesNow)
      .filter(({ key }) => this.isActive(key))
      .slice(0, MAX_COMPOSITE_LAYERS)
    perfProbe.end('layers.plan')
    const opacities: number[] = this.material.uniforms.uOpacity!.value
    const blends: number[] = this.material.uniforms.uBlend!.value
    const regions: THREE.Vector2[] = this.material.uniforms.uRegion!.value
    const durationMs = this.isCovered() ? 0 : getParticleCrossfadeDurationMs()
    this.regionFade.keepOnly(planned.map(({ key }) => key))
    const isShaped = (): boolean => planned.some(({ key }) => this.regionFade.isShaped(key))
    const newest = usesRegions(planned) || isShaped() ? this.getPersonMask?.() ?? null : null
    planned.forEach(({ key, region }, slot) => {
      const isLeaving = targetOpacity(meta, key) === 0 || (this.layers.get(key)?.isFadingOut?.() ?? false)
      regions[slot]?.set(...this.regionFade.step(key, { region, hasMask: newest !== null, isLeaving }, deltaTime, durationMs))
    })
    this.drewRegions = usesRegions(planned) || isShaped()
    this.lastPeople = newest ?? (isShaped() ? this.lastPeople : null)
    const people = this.lastPeople
    this.material.uniforms.uPersonMask!.value = people?.mask ?? this.blank
    this.material.uniforms.uPersonStrength!.value = people?.strength ?? 0
    this.material.uniforms.uHasMask!.value = people !== null
    // The camera is drawn mirrored, a clip is not.
    this.material.uniforms.uMaskMirrored!.value = people?.clip === null
    const { x, y, width, height } = people?.crop ?? FULL_CROP
    this.material.uniforms.uMaskCrop!.value.set(x, y, width, height)
    // Every layer in the stack, not only the planned ones: one at opacity 0 is not drawn, but what it plays goes on.
    order.forEach((key) => this.layers.get(key)?.update?.(deltaTime))
    let spill: Spill | null = null
    planned.forEach(({ key, opacity, blendMode }, slot) => {
      const target = this.getTarget(key)
      const layer = this.layers.get(key)
      perfProbe.begin(`layer.${key}`, true)
      layer?.render(target, deltaTime, audio)
      perfProbe.end(`layer.${key}`)
      const texture = this.spillMaterial ? layer?.getRegionSpill?.() ?? null : null
      if (texture) spill ??= { texture, slot, isMasking: layer?.isSpillMasking?.() ?? true, isCutOut: layer?.isSpillCutOut?.() ?? false }
      this.material.uniforms[`uLayer${slot}`]!.value = target.texture
      opacities[slot] = opacity
      blends[slot] = BLEND_CODES[blendMode]
    })
    for (let slot = planned.length; slot < MAX_COMPOSITE_LAYERS; slot++) {
      this.material.uniforms[`uLayer${slot}`]!.value = this.blank
      opacities[slot] = 0
      blends[slot] = BLEND_CODES.mask
    }
    this.material.uniforms.uCount!.value = planned.length
    this.drawnKeys = planned.map(({ key }) => key)
    this.showSpill(spill)
  }

  /** Draws this frame with the spill's program when a layer has one, and with the plain one otherwise. */
  private showSpill = (spill: Spill | null): void => {
    const material = spill ? this.spillMaterial : null
    this.quad.material = material ?? this.material
    if (!material || !spill) return
    material.uniforms.uSpill!.value = spill.texture
    material.uniforms.uSpillSlot!.value = spill.slot
    material.uniforms.uSpillMasks!.value = spill.isMasking
    material.uniforms.uSpillCutOut!.value = spill.isCutOut
  }

  /** Whether a layer is on screen, one fading out included. */
  isShowing = (key: LayerId): boolean => (this.effectiveOpacity[key] ?? 0) > 0

  /** The meta to draw with: a layer that is off but still fading out keeps the blend mode and region it was on with. */
  private withLeavingMeta = (order: readonly LayerId[], meta: LayersConfigSection['meta']): LayersConfigSection['meta'] => {
    let shown = meta
    order.forEach((key) => {
      const own = meta[key]
      if (own?.enabled.value) {
        this.lastOnMeta[key] = own
        return
      }
      const last = this.lastOnMeta[key]
      if (last && this.isShowing(key)) shown = { ...shown, [key]: last }
    })
    return shown
  }

  private isActive = (key: LayerId): boolean => {
    const layer = this.layers.get(key)
    if (!layer || this.isJoined?.(key) === false) return false
    return layer.isActive?.() ?? true
  }

  /**
   * Eases each layer's effective opacity toward its target over the shared particle crossfade duration. A layer seen
   * for the first time starts at its target, so nothing fades in on load, unless the layers join one by one (isJoined), when it fades in too.
   */
  private stepOpacities = (
    deltaTime: number,
    order: readonly LayerId[],
    meta: LayersConfigSection['meta'],
  ): Partial<Record<LayerId, number>> => {
    const durationMs = getParticleCrossfadeDurationMs()
    const isMaskStarting = this.isMaskStarting() && !this.isCovered()
    order.forEach((key) => {
      const layer = this.layers.get(key)
      const target = layer?.isFadingOut?.() ? 0 : targetOpacity(meta, key)
      const active = this.isActive(key)
      // A layer that just became active (e.g. the first video clip was selected, or it just joined) fades in from 0. Not on first sight
      // without isJoined, so nothing fades in on load there.
      const seenBefore = this.wasActive[key] !== undefined || this.isJoined !== undefined
      const startsFromZero = seenBefore && this.wasActive[key] !== true && active
      this.wasActive[key] = active
      const current = startsFromZero ? 0 : this.effectiveOpacity[key]
      if (isMaskStarting && !current && target > 0 && meta[key]?.region !== 'everywhere') {
        this.effectiveOpacity[key] = 0
        return
      }
      const next = current === undefined ? target : stepOpacity(current, target, deltaTime, durationMs)
      this.effectiveOpacity[key] = next
      if (!current && next > 0) layer?.onShown?.()
      if (next === 0 && target === 0) layer?.onHidden?.()
    })
    return this.effectiveOpacity
  }

  /**
   * Draws the stack as it is off a person, everywhere: a layer on People is left out and one on Background is whole. What the Disperse
   * shows where a piece of a person has left. The same as the frame itself while no layer has a region.
   */
  renderBehind = (target: THREE.WebGLRenderTarget): void => {
    const hasMask = this.material.uniforms.uHasMask!
    const had = hasMask.value
    hasMask.value = false
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.scene, this.camera)
    hasMask.value = had
  }

  /** Draws the stack without one layer: what the Disperse shows where a piece of the logo has left. The frame itself when that layer is not drawn. */
  renderWithout = (layer: Layer, target: THREE.WebGLRenderTarget): void => {
    const slot = this.slotOf(layer)
    const opacities: number[] = this.material.uniforms.uOpacity!.value
    const had = slot === null ? 0 : opacities[slot] ?? 0
    if (slot !== null) opacities[slot] = 0
    this.renderer.setRenderTarget(target)
    this.renderer.render(this.scene, this.camera)
    if (slot !== null) opacities[slot] = had
  }

  /** The picture a layer drew this frame (its own target), or null when it was not drawn. */
  getPictureOf = (layer: Layer): THREE.Texture | null => {
    const slot = this.slotOf(layer)
    const key = slot === null ? undefined : this.drawnKeys[slot]
    return (key && this.targets.get(key)?.texture) ?? null
  }

  private slotOf = (layer: Layer): number | null => {
    const slot = this.drawnKeys.findIndex((key) => this.layers.get(key) === layer)
    return slot < 0 ? null : slot
  }

  /** Draws the composite pass straight to the screen. */
  composite = (): void => {
    this.renderer.setRenderTarget(null)
    this.renderer.render(this.scene, this.camera)
  }

  /** Changes a layer's render target scale (against the drawing buffer) while it is running; an existing target is resized in place. */
  setResolutionScale = (key: LayerId, scale: number): void => {
    if (this.resolutionScale[key] === scale) return
    this.resolutionScale[key] = scale
    const target = this.targets.get(key)
    if (!target) return
    const { x, y } = this.renderer.getDrawingBufferSize(new THREE.Vector2())
    const [w, h] = this.targetSize(key, x, y)
    perfProbe.count(`resize.${key}`)
    target.setSize(w, h)
  }

  resize = (width: number, height: number): void => {
    this.targets.forEach((target, key) => {
      const [w, h] = this.targetSize(key, width, height)
      target.setSize(w, h)
    })
    this.layers.forEach((layer) => layer.resize(width, height))
  }

  dispose = (): void => {
    this.targets.forEach((target) => target.dispose())
    this.targets.clear()
    this.layers.forEach((layer) => layer.dispose())
    this.blank.dispose()
    this.material.dispose()
    this.spillMaterial?.dispose()
    this.quad.geometry.dispose()
  }

  private getTarget = (key: LayerId): THREE.WebGLRenderTarget => {
    const existing = this.targets.get(key)
    if (existing) return existing
    const { x, y } = this.renderer.getDrawingBufferSize(new THREE.Vector2())
    const [w, h] = this.targetSize(key, x, y)
    // Only the logo needs a depth buffer (Layer.needsDepth): its opaque caps and walls hide the far face and the inside of the 3D solid. The other
    // layers draw with depth testing off (additive points, full-screen quads), so one would only cost memory bandwidth to clear.
    // The logo's is 16-bit, as three r125 made every depth buffer (newer three makes 24-bit ones): the caps' and walls' polygon offset was
    // tuned against it, and a 24-bit one picks a different side at a few pixels of the outline.
    const needsDepth = this.layers.get(key)?.needsDepth === true
    const depthTexture = needsDepth ? new THREE.DepthTexture(w, h, THREE.UnsignedShortType) : null
    const target = new THREE.WebGLRenderTarget(w, h, { depthBuffer: needsDepth, depthTexture })
    this.targets.set(key, target)
    return target
  }

  private targetSize = (key: LayerId, width: number, height: number): [number, number] => {
    const requested = this.resolutionScale[key] ?? 1
    // A supersampled target stops growing at the cap, so a big screen never asks for a huge texture.
    const scale = requested > 1 ? Math.max(1, Math.min(requested, SUPERSAMPLE_MAX_SIDE_PX / Math.max(width, height))) : requested
    return [Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale))]
  }
}
