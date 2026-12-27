import * as THREE from 'three'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import type { LayerSections } from '../../config/layerSections'
import { getParticleCrossfadeDurationMs, MAX_CROSSFADE_GENERATIONS } from '../../config/visualizer.config'
import { compileScene } from './compile-scene'
import { HopalongVisualizer } from '../hopalong-visualizer'
import { Layer } from './layer'

type ParticleCrossfade = {
  outgoing: HopalongVisualizer
  elapsedMs: number
  durationMs: number
}

/**
 * Orbit (Hopalong particles) as a layer, seen through the steered camera. Owns the particle crossfades between generations. Bloom
 * and shockwave run once on the final composite.
 */
export class OrbitLayer implements Layer {
  private visualizer: HopalongVisualizer
  /** Older generations still fading out, oldest first. */
  private crossfades: ParticleCrossfade[] = []
  /** Current (newest) visualizer's own fade-in progress. */
  private incomingElapsedMs = getParticleCrossfadeDurationMs()
  /** Generations dropped while hidden (onShown), freed after the next draw: freeing them first would free the program the new one uses. */
  private retired: ParticleCrossfade[] = []
  /** How far the orbit tilts with a person's body, in radians clockwise (the People tab's Lean). */
  private lean = 0

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly sections: LayerSections<'orbit' | 'particle'>,
    private readonly camera: THREE.Camera,
  ) {
    this.visualizer = new HopalongVisualizer(sections)
    this.visualizer.init()
  }

  compile = (): Promise<void> => compileScene(this.renderer, this.visualizer.getScene(), this.camera)

  render = (target: THREE.WebGLRenderTarget, deltaTime: number, audio: AudioSnapshot): void => {
    if (this.particleConfigChanged()) this.startCrossfade()
    this.visualizer.update(deltaTime, audio)
    this.crossfades.forEach((cf) => cf.outgoing.update(deltaTime, audio))
    this.advanceCrossfades(deltaTime)
    this.renderer.setRenderTarget(target)
    this.renderer.setClearColor(0x000000, 1)
    this.renderer.clear()
    // Here, not in setLean: a crossfade may just have made a new visualizer, whose scene is the one drawn.
    this.visualizer.setLean(this.lean)
    this.renderer.render(this.visualizer.getScene(), this.camera)
    this.renderer.setRenderTarget(null)
    this.freeRetired()
  }

  /** Takes the config as it is now with no crossfade: what the orbit was before it was hidden must not fade out again as it comes in. */
  onShown = (): void => {
    if (this.particleConfigChanged()) this.startCrossfade()
    this.visualizer.settle()
    this.crossfades.forEach((cf) => {
      cf.outgoing.objects.forEach((obj) => cf.outgoing.scene.add(obj))
      this.retired.push(cf)
    })
    this.crossfades = []
    this.incomingElapsedMs = getParticleCrossfadeDurationMs()
  }

  private freeRetired = (): void => {
    this.retired.forEach(this.finalizeOutgoing)
    this.retired = []
    this.visualizer.freeRetired()
  }

  /** Tilts the orbit with a person's body (HopalongVisualizer.setLean). Set before the frame's render. */
  setLean = (angle: number): void => {
    this.lean = angle
  }

  // The camera is the pipeline's (SteeredCamera), which resizes it.
  resize = (): void => {}

  dispose = (): void => {
    this.crossfades.forEach(this.finalizeOutgoing)
    this.crossfades = []
    this.freeRetired()
    this.visualizer.destroyVisualization()
  }

  private particleConfigChanged = (): boolean => {
    const particleSection: Record<string, { value: unknown }> = this.sections.particle
    const visualizer = this.visualizer as unknown as Record<string, unknown>
    return Object.keys(particleSection).some((setting) => visualizer[setting] !== particleSection[setting]?.value)
  }

  /**
   * Particle Config changes require rebuilding the particle system from scratch (new
   * geometry/material per particle), so we can't tween the old system into the new one --
   * instead run both simultaneously, reparented into the same live scene, and crossfade
   * their opacity so there's never a frame where particles are just gone. Up to
   * MAX_CROSSFADE_GENERATIONS generations (1 incoming + N-1 still-fading outgoing) can be
   * alive at once, each fading out independently on its own timeline, rather than always
   * truncating whatever was fading when the next change lands.
   */
  private startCrossfade = (): void => {
    // Adding a new generation would exceed the cap -- force-finish the oldest still-fading
    // one(s) immediately to make room, rather than growing the list unbounded.
    while (this.crossfades.length >= MAX_CROSSFADE_GENERATIONS - 1) {
      this.finalizeOutgoing(this.crossfades.shift()!)
    }

    const outgoing = this.visualizer
    // It may still be mid-fade-in itself -- snap to full opacity before demoting it to an
    // outgoing generation, so its own fade-out starts from fully visible instead of jumping
    // from wherever its fade-in had gotten to.
    this.setParticleOpacity(outgoing, 1)
    // The config already reflects the incoming preset by the time this runs, and outgoing
    // still polls it (updateOrbit()'s interval, switcheroo's regenerate) -- freeze it so it
    // fades out its own last shape instead of reshaping itself around the new preset's orbit
    // params mid-fade.
    outgoing.freezeConfig()
    const incoming = new HopalongVisualizer(this.sections)
    incoming.init()

    // THREE.Object3D#add() reparents automatically. Every particle object currently alive --
    // outgoing's own plus every still-fading older generation's -- needs to move into the new
    // incoming's scene, since that's the only scene that gets rendered; a generation left
    // behind in an intermediate visualizer's scene would stop being rendered.
    const liveObjects = [outgoing, ...this.crossfades.map((cf) => cf.outgoing)].flatMap((v) => v.objects)
    liveObjects.forEach((obj) => incoming.scene.add(obj))
    this.setParticleOpacity(incoming, 0)

    this.visualizer = incoming
    this.incomingElapsedMs = 0
    this.crossfades.push({ outgoing, elapsedMs: 0, durationMs: getParticleCrossfadeDurationMs() })
  }

  private advanceCrossfades = (deltaTime: number): void => {
    const incomingDurationMs = getParticleCrossfadeDurationMs()
    if (this.incomingElapsedMs < incomingDurationMs) {
      this.incomingElapsedMs = Math.min(incomingDurationMs, this.incomingElapsedMs + deltaTime)
      this.setParticleOpacity(this.visualizer, this.incomingElapsedMs / incomingDurationMs)
    }

    this.crossfades = this.crossfades.filter((cf) => {
      cf.elapsedMs += deltaTime
      const t = Math.min(1, cf.elapsedMs / cf.durationMs)
      this.setParticleOpacity(cf.outgoing, 1 - t)
      if (t < 1) return true
      this.finalizeOutgoing(cf)
      return false
    })
  }

  private finalizeOutgoing = (cf: ParticleCrossfade): void => {
    // Move the outgoing particle systems back into their own (unrendered) scene so
    // outgoing.destroyVisualization()'s disposeScene() can dispose their geometry/material/
    // textures through its existing traversal, instead of duplicating that logic here.
    cf.outgoing.objects.forEach((obj) => cf.outgoing.scene.add(obj))
    cf.outgoing.destroyVisualization()
  }

  private setParticleOpacity = (visualizer: HopalongVisualizer, opacity: number): void => {
    visualizer.objects.forEach((obj) => {
      obj.myMaterial.opacity = opacity
    })
  }
}
