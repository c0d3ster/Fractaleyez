import * as THREE from 'three'

import type { AudioSnapshot } from '../audioanalysis/audio-snapshot'
import type { LayerSections } from '../config/layerSections'
import { getResolvedSpriteUrl } from '../utils/spriteCache'
import { acquireSpriteTexture, releaseSpriteTexture } from '../utils/textureCache'
import { getParticleCrossfadeDurationMs, MAX_CROSSFADE_GENERATIONS } from '../config/visualizer.config'
import { userConfig } from '../config/user.config'
import { userHeading, wrapAngle } from '../config/heading'
import { HeadingFollower } from '../config/headingFollower'
import { DisplayedColor } from '../config/colorTransition'
import { presetLoadCount } from '../config/presetLoads'
import { getDisplayedColor } from '../config/displayedColor'
import { sampleLut } from '../config/paletteLut'
import { getMusicSpeedMultiplier } from './music-speed'
import { geometryGroup, isReshapedOnBeat } from './orbit-geometry-groups'
import { orbitColorBand } from './orbit-color-bands'
import { KICK_DEPTH, kickStrength } from './orbit-kick'
import { getOrbitType } from './orbit-types'
import { holdNearTunnel } from './layers/tunnel-projection'

/*
 * ORIGINAL AUTHOR: Iacopo Sassarini
 * Modifications made by Cody Douglass and Conor O'Neill
 */

// Longest frame (ms) that advances Z motion, so a tab stall doesn't launch particles.
const maxMotionDeltaMs = 100

/** How quickly the kick eases back (ms for it to fall to about a third). */
const KICK_EASE_MS = 200
/** Below this the kick is over and the shape rests on the knobs. */
const KICK_REST = 0.01

// Orbit parameters
let a = 0; let b = 0; let c = 0; let d = 0; let e = 0

type SubsetPoint = {
  x: number
  y: number
  vertex: THREE.Vector3
}

type ParticleSystem = THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> & {
  myMaterial: THREE.PointsMaterial
  myLevel: number
  mySubset: number
  /** Raw sprite entry (e.g. 'galaxySprite.png') this object was built with, so an orbit-shape
   * crossfade can rebuild an equivalent object without re-deriving the round-robin sprite index. */
  mySpriteUrl: string
  needsUpdate: number
}

/** In-flight opacity crossfade between an orbit-shape change's old and new particle objects,
 * scoped to a single visualizer -- see startOrbitFade(). */
type OrbitFade = {
  outgoing: ParticleSystem[]
  elapsedMs: number
  durationMs: number
  /** The Scale it was made at, which says where its systems wrap back to the far end. */
  scaleFactor: number
}

export class HopalongVisualizer {
  /** How far the last beat's kick still bends a smooth type's Angle (1 on the beat, easing to 0); see morphOnBeat. */
  private kick = 0
  /** Which way the next kick bends, flipped each beat. */
  private kickSign = 1
  /** The last beat's kick strength, from the travel speed on that beat (kept while it eases back, so it fades smoothly). */
  private kickScale = 1
  particlesPerLayer: number
  layers: number
  levels: number
  colorState: DisplayedColor
  private colorKey: string
  levelDepth: number
  particleSize: number
  needsParticleReset: boolean
  lights: THREE.PointLight[]
  objects: ParticleSystem[]
  hueValues: number[]
  scene: THREE.Scene
  sprites: string[]
  startTimer: Date | null
  deltaTime: number
  elapsedTime: number
  audioPeak: boolean
  peakCountdown: number
  lastOrbitParams: { a: number; b: number; c: number; d: number; e: number; kind: number; scaleFactor: number }
  /** `drawn`: how many of each layer's particles are drawn (see OrbitType.drawn); the rest stay out of the draw range. */
  orbit: { subsets: SubsetPoint[][]; xMin: number; xMax: number; yMin: number; yMax: number; scaleX: number; scaleY: number; drawn: number }
  private updateInterval: ReturnType<typeof setInterval> | undefined
  /** Set once this visualizer becomes the outgoing half of a crossfade, so it stops reshaping
   * its orbit from window.config (already overwritten with the incoming preset's values by the
   * time the fade starts) and just fades out its last known shape instead. */
  private frozen: boolean
  /** Older orbit-shape generations still fading out, oldest first. */
  private orbitFades: OrbitFade[]
  /** Shapes dropped by settle, freed after the next draw (freeRetired). */
  private retiredFades: OrbitFade[] = []
  /** Current (newest) orbit shape's own fade-in progress. */
  private orbitIncomingElapsedMs: number
  /**
   * How far the clockwise group of systems has turned (radians clockwise), which the Rotation dial draws. Starts where the
   * dial points, so an orbit built after a preset load (or for a crossfade) starts on that bearing, not straight up.
   */
  private bearing = userHeading.angle
  private readonly headingFollower = new HeadingFollower(userHeading)
  private seenLoads = presetLoadCount()

  /** `sections` are the Orbit layer's own (layerSections), read live. */
  constructor(private readonly sections: LayerSections<'orbit' | 'particle'>) {
    this.particlesPerLayer = this.sections.particle.particlesPerLayer.value
    this.layers = this.sections.particle.layers.value
    this.levels = this.sections.particle.levels.value
    this.colorState = getDisplayedColor()
    this.colorKey = this.colorState.key
    this.levelDepth = 500
    this.particleSize = this.sections.particle.particleSize.value
    this.needsParticleReset = false
    this.lights = []
    this.objects = []
    this.hueValues = []
    this.scene = new THREE.Scene()
    this.scene.fog = new THREE.FogExp2(0x000000, 0.0013)
    this.sprites = this.sections.particle.sprites.value
    this.startTimer = null
    this.deltaTime = 0
    this.elapsedTime = 0
    this.audioPeak = false
    this.peakCountdown = 0
    // Seeded from the live config (not null) so the first updateOrbit() poll after
    // construction doesn't see a spurious "changed" diff and kick off a needless orbit fade.
    this.lastOrbitParams = {
      a: this.sections.orbit.a.value,
      b: this.sections.orbit.b.value,
      c: this.sections.orbit.c.value,
      d: this.sections.orbit.d.value,
      e: this.sections.orbit.e.value,
      kind: this.sections.orbit.kind.value,
      scaleFactor: this.sections.user.scaleFactor.value
    }
    this.orbit = { subsets: [], xMin: 0, xMax: 0, yMin: 0, yMax: 0, scaleX: 0, scaleY: 0, drawn: 0 }
    this.updateInterval = undefined
    this.frozen = false
    this.orbitFades = []
    this.orbitIncomingElapsedMs = getParticleCrossfadeDurationMs()

    for (let i = 0; i < this.layers; i++) {
      const subsetPoints: SubsetPoint[] = []
      for (let j = 0; j < this.particlesPerLayer; j++) {
        subsetPoints[j] = { x: 0, y: 0, vertex: new THREE.Vector3(0, 0, 0) }
      }
      this.orbit.subsets.push(subsetPoints)
      this.hueValues[i] = Math.random()
    }
  }

  init(): void {
    let count = 1
    let particleIndex = 0
    this.setLights()

    this.generateOrbit()

    // Systems of one subset that Switcheroo always reshapes together share a geometry (see orbit-geometry-groups.ts).
    const sharedGeometries = new Map<number, THREE.BufferGeometry>()

    for (let level = 0; level < this.levels; level++) {
      for (let s = 0; s < this.layers; s++) {
        const geometry = this.sharedGeometry(sharedGeometries, s, this.objects.length)

        particleIndex = count % this.sprites.length
        const spriteUrl = this.sprites[particleIndex]!
        const sprite = acquireSpriteTexture(getResolvedSpriteUrl(spriteUrl))
        const material = new THREE.PointsMaterial({
          size: this.particleSize,
          map: sprite,
          blending: THREE.AdditiveBlending,
          depthTest: false,
          transparent: true,
          vertexColors: true
        })
        material.onBeforeCompile = holdNearTunnel

        const particles: ParticleSystem = Object.assign(new THREE.Points(geometry, material), {
          myMaterial: material,
          myLevel: level,
          mySubset: s,
          mySpriteUrl: spriteUrl,
          needsUpdate: 0,
        })
        particles.position.x = 0
        particles.position.y = 0
        particles.position.z = -this.levelDepth * level - (s * this.levelDepth / this.layers) + this.sections.user.scaleFactor.value / 2
        this.colorize(particles, s)
        this.objects.push(particles)
        this.scene.add(particles)
        count++
      }
    }

    this.updateInterval = setInterval(() => { this.updateOrbit() }, 250)
  }

  update(deltaTime: number, audioData: AudioSnapshot): void {
    this.advanceOrbitFade(deltaTime)
    this.syncColor()

    if (audioData.beat.active) {
      this.audioPeak = true
    }
    // Switcheroo reshapes once per beat (the frame the peak crosses the threshold), not on every frame the peak stays
    // up: that rebuilt the whole orbit and re-uploaded every buffer for several frames a beat, which doubled the frame
    // time on a slower CPU, and the shape just holds until the next beat anyway.
    if (audioData.beat.fresh && window.config.effects.colorShift.value) this.rerollColors()

    // A type or scale change crossfades on the frame it happens, before anything reshapes: the objects on screen hold the old orbit and
    // fade out with it, and a beat reshape or a kick left over from the old type would otherwise write the new shape into them first.
    // A preset load does it on its first frame too, not on the poll, so its bearing below never turns the old orbit at full opacity.
    const loads = presetLoadCount()
    if (
      !this.frozen
      && (loads !== this.seenLoads
        || this.sections.orbit.kind.value !== this.lastOrbitParams.kind
        || this.sections.user.scaleFactor.value !== this.lastOrbitParams.scaleFactor)
    ) {
      this.kick = 0
      this.updateOrbit()
    }
    this.seenLoads = loads

    const switcherooBeat = audioData.beat.fresh && window.config.effects.switcheroo.value && !this.frozen
    // A smooth type takes Switcheroo as a kick that bends its shape and eases back; the others reshape on the beat.
    const smooth = getOrbitType(this.sections.orbit.kind.value).smooth === true
    const reshapeOnBeat = switcherooBeat && !smooth

    this.deltaTime = deltaTime
    this.elapsedTime += deltaTime

    const musicSpeedMultiplier = getMusicSpeedMultiplier(audioData)
    if (smooth && !this.frozen) this.morph(deltaTime, switcherooBeat, this.sections.user.speed.value * musicSpeedMultiplier)

    // Seconds-based like Julia (deltaTime is in ms), so the spin rate doesn't depend on the frame rate. The turn is what a
    // drag on the Rotation dial still owes; every system takes it the way it takes the step, so Cyclone's opposite
    // groups turn opposite ways and the dial follows the clockwise group.
    const rotationStep = this.sections.user.rotationSpeed.value * userConfig.rotationSpeed_RAD_PER_SEC_PER_UNIT
      * musicSpeedMultiplier * (this.deltaTime / 1000)
    const isLeaving = this.frozen || this.sections.isLeaving
    const turn = isLeaving ? 0 : this.headingFollower.takeTurn(this.bearing)
    const spin = rotationStep + turn
    this.bearing = wrapAngle(this.bearing + spin)
    // A visualizer fading out is not the one on screen, so it must not move the dial.
    if (!isLeaving) userHeading.report(this.bearing)

    let count = 0
    let switcherooGenerated = false
    // A geometry shared by several systems is rewritten and uploaded once.
    const reshaped = reshapeOnBeat ? new Set<THREE.BufferGeometry>() : null

    this.objects.forEach((obj, index) => {
      const wasAudioPeak = this.audioPeak

      if (wasAudioPeak) {
        this.peakCountdown--
        if (this.peakCountdown <= 0) {
          this.audioPeak = false
          this.peakCountdown = 100
        }
      }

      // Switcheroo reshapes obj's own buffer to the current orbit -- only ever the primary
      // (incoming) object. Applying it to an in-flight orbit fade's outgoing object would
      // reshape it into the *new* orbit mid-fade, defeating the crossfade entirely.
      if (reshaped && isReshapedOnBeat(count)) {
        if (!switcherooGenerated) {
          this.generateOrbit()
          switcherooGenerated = true
        }
        if (!reshaped.has(obj.geometry)) {
          reshaped.add(obj.geometry)
          const currentSubset = this.orbit.subsets[obj.mySubset]!
          const posArray = obj.geometry.attributes.position!.array as Float32Array
          for (let i = 0; i < this.particlesPerLayer; i++) {
            posArray[i * 3] = currentSubset[i]!.vertex.x
            posArray[i * 3 + 1] = currentSubset[i]!.vertex.y
          }
          obj.geometry.attributes.position!.needsUpdate = true
          obj.geometry.setDrawRange(0, this.orbit.drawn)
        }
      }

      this.applyParticleMotion(obj, count, musicSpeedMultiplier, wasAudioPeak, spin, this.lastOrbitParams.scaleFactor)

      // Every still-fading orbit generation's outgoing objects should keep drifting/rotating/
      // color-shifting just like they would have without the fade -- only their shape and
      // opacity differ from the incoming set, so they get the same per-frame motion, paired
      // by index. Not the turn, which is the new orbit's bearing, nor its Scale, which would move them to the other end of the tunnel.
      this.orbitFades.forEach((fade) => {
        const outgoingObj = fade.outgoing[index]
        if (outgoingObj) {
          this.applyParticleMotion(outgoingObj, count, musicSpeedMultiplier, wasAudioPeak, rotationStep, fade.scaleFactor)
        }
      })

      count++
    })
  }

  /** A palette spot as the Color config shows it: turned by the phase, then desaturated toward gray by the Saturation setting. */
  private paletteColor = (spot: number): [number, number, number] => {
    const { lut, phase, saturation } = this.colorState
    const [red, green, blue] = sampleLut(lut, spot + phase)
    const luma = 0.299 * red + 0.587 * green + 0.114 * blue
    return [luma + (red - luma) * saturation, luma + (green - luma) * saturation, luma + (blue - luma) * saturation]
  }

  // hueValues holds each subset's raw 0..1 position; the Color config's palette decides what color that is. At Cycles 1 (or less) a
  // subset is that one color, set on its material, exactly as the orbit always was. Above 1 the subset is split along its particles into
  // bands (see orbitColorBand), each band a further share of the palette round, so Cycles 2 gives each subset two colors and 8 nearly the
  // whole palette; those go into the shared geometry's per-particle colors and the material turns white.
  private colorize = (obj: ParticleSystem, subset: number): void => {
    const spot = this.hueValues[subset]!
    const { cycles } = this.colorState
    const colors = obj.geometry.getAttribute('color') as THREE.BufferAttribute | undefined
    const banded = cycles > 1 && colors !== undefined
    if (!banded) {
      obj.myMaterial.color.setRGB(...this.paletteColor(spot))
      if (colors && obj.geometry.userData.colorBands !== undefined) {
        ;(colors.array as Float32Array).fill(1)
        colors.needsUpdate = true
        obj.geometry.userData.colorBands = undefined
      }
      return
    }
    obj.myMaterial.color.setRGB(1, 1, 1)
    // Systems of one subset share a geometry, so it is written once per change of colors.
    const bandsKey = `${this.colorState.key}|${spot}`
    if (obj.geometry.userData.colorBands === bandsKey) return
    obj.geometry.userData.colorBands = bandsKey
    const bandColors: [number, number, number][] = []
    const array = colors.array as Float32Array
    const count = colors.count
    for (let i = 0; i < count; i++) {
      const band = orbitColorBand(i, count, cycles)
      const color = bandColors[band] ?? (bandColors[band] = this.paletteColor(spot + band / cycles))
      array[i * 3] = color[0]
      array[i * 3 + 1] = color[1]
      array[i * 3 + 2] = color[2]
    }
    colors.needsUpdate = true
  }

  // Color Shift: each beat gives every subset a new spot on the palette and recolors the live and fading particles.
  private rerollColors = (): void => {
    for (let s = 0; s < this.layers; s++) {
      this.hueValues[s] = Math.random()
    }
    const recolor = (obj: ParticleSystem): void => this.colorize(obj, obj.mySubset)
    this.objects.forEach(recolor)
    this.orbitFades.forEach((fade) => fade.outgoing.forEach(recolor))
  }

  // The Color config sits outside the particle diff that rebuilds the system, so a change recolors the existing
  // particles in place. The shown colors ease toward the config over the crossfade time (see displayedColor.ts), so
  // this runs on every frame they move; the state is updated in place, so the key says whether it changed.
  private syncColor = (): void => {
    const next = getDisplayedColor()
    if (next.key === this.colorKey) return
    this.colorKey = next.key
    this.colorState = next
    const recolor = (obj: ParticleSystem): void => this.colorize(obj, obj.mySubset)
    this.objects.forEach(recolor)
    this.orbitFades.forEach((fade) => fade.outgoing.forEach(recolor))
  }

  /** `spin` is how far this frame turns the clockwise group (the Rotation step plus any turn a drag on the dial asked for). */
  private applyParticleMotion = (obj: ParticleSystem, count: number, musicSpeedMultiplier: number, applyPeakEffects: boolean, spin: number, scaleFactor: number): void => {
    // Per-second like the rotation below; delta is clamped to maxMotionDeltaMs.
    const zStep = this.sections.user.speed.value * musicSpeedMultiplier * userConfig.speed_UNITS_PER_SEC_PER_UNIT
      * (Math.min(this.deltaTime, maxMotionDeltaMs) / 1000)
    obj.position.z += zStep

    if (applyPeakEffects) {
      if (window.config.effects.wobWob.value) {
        obj.position.z -= zStep * 2
      }
    }

    if (obj.position.z > scaleFactor / 2) {
      obj.position.setZ(-(this.levels - 1) * this.levelDepth + this.levelDepth)
    }

    if (window.config.effects.cyclone.value) {
      if (count % 3 === 0) {
        obj.rotation.z -= spin
      } else if (count % 3 === 1) {
        obj.rotation.z += spin
      }
    } else {
      // rotation.z grows counter-clockwise, so subtract: a positive Rotation (slider to the right) is clockwise.
      obj.rotation.z -= spin
    }

  }

  /** The geometry for the system at `objectIndex` of `subset`, built from the current orbit the first time its group asks for it. */
  private sharedGeometry = (geometries: Map<number, THREE.BufferGeometry>, subset: number, objectIndex: number): THREE.BufferGeometry => {
    const group = geometryGroup(subset, objectIndex)
    const existing = geometries.get(group)
    if (existing) return existing
    const geometry = new THREE.BufferGeometry().setFromPoints(this.orbit.subsets[subset]!.map((point) => point.vertex))
    // Per-particle colors, multiplied by the material's: white (no change) until Cycles above 1 bands the layer (see colorize).
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.particlesPerLayer * 3).fill(1), 3))
    geometry.setDrawRange(0, this.orbit.drawn)
    geometries.set(group, geometry)
    return geometry
  }

  getScene(): THREE.Scene {
    return this.scene
  }

  /**
   * Tilts everything by `angle`, in radians clockwise, on top of the bearing Rotation turns (the People tab's Lean). It turns the scene,
   * not the systems: their own `rotation.z` is what builds up each frame, and with Cyclone half of them turn the other way, but all of
   * them lean the same way. The bearing and the Rotation dial never see it.
   */
  setLean = (angle: number): void => {
    // rotation.z grows counter-clockwise. With no tilt it is the 0 the scene was made with, never -0.
    const turn = angle === 0 ? 0 : -angle
    if (this.scene.rotation.z !== turn) this.scene.rotation.z = turn
  }

  /** Shows the config's orbit at once, at full opacity, with no older shape fading out. For a layer coming back from hidden. */
  settle = (): void => {
    this.kick = 0
    this.updateOrbit()
    this.orbitFades.forEach((fade) => {
      fade.outgoing.forEach((obj) => this.scene.remove(obj))
      this.retiredFades.push(fade)
    })
    this.orbitFades = []
    this.orbitIncomingElapsedMs = getParticleCrossfadeDurationMs()
    this.setObjectsOpacity(this.objects, 1)
  }

  /** Frees what settle dropped. Called once the new shape has drawn, so the program they share is never without a user. */
  freeRetired = (): void => {
    this.retiredFades.forEach(this.finalizeOutgoingOrbitFade)
    this.retiredFades = []
  }

  updateOrbit(): void {
    if (this.frozen) return

    const newA = this.sections.orbit.a.value
    const newB = this.sections.orbit.b.value
    const newC = this.sections.orbit.c.value
    const newD = this.sections.orbit.d.value
    const newE = this.sections.orbit.e.value
    const newKind = this.sections.orbit.kind.value
    const newScaleFactor = this.sections.user.scaleFactor.value

    const paramsChanged = newA !== this.lastOrbitParams.a
      || newB !== this.lastOrbitParams.b
      || newC !== this.lastOrbitParams.c
      || newD !== this.lastOrbitParams.d
      || newE !== this.lastOrbitParams.e
      || newKind !== this.lastOrbitParams.kind
      || newScaleFactor !== this.lastOrbitParams.scaleFactor

    if (!paramsChanged) return

    // Existing particles' Z positions (and the wrap threshold in applyParticleMotion) were
    // computed relative to the old scaleFactor -- shift them by half the delta so depth/wrap
    // behavior stays consistent under the new one, same compensation the old in-place
    // updateOrbit() applied before this became a crossfade.
    const oldScaleFactor = this.lastOrbitParams.scaleFactor
    const depthShift = (newScaleFactor - this.lastOrbitParams.scaleFactor) / 2

    const sameType = newKind === this.lastOrbitParams.kind && newScaleFactor === this.lastOrbitParams.scaleFactor
    this.lastOrbitParams = { a: newA, b: newB, c: newC, d: newD, e: newE, kind: newKind, scaleFactor: newScaleFactor }

    // A smooth type follows its knobs live; the kick, if one is still easing out, carries on from the new knobs.
    if (sameType && getOrbitType(newKind).smooth) {
      this.generateOrbit(this.kickAmount())
      this.reshapeInPlace()
      return
    }

    this.generateOrbit()

    for (let s = 0; s < this.layers; s++) {
      this.hueValues[s] = Math.random()
    }

    this.startOrbitFade(depthShift, oldScaleFactor)
  }

  /**
   * Orbit param changes used to overwrite the existing particle objects' position buffers
   * directly, snapping to the new shape in one frame -- same jarring "instant jump" the particle
   * crossfade (OrbitLayer.startCrossfade()) was built to avoid for Particle Config changes.
   * This applies the identical double-buffer opacity technique, just scoped to this visualizer's
   * own objects instead of swapping the whole visualizer: build a parallel set of objects at the
   * new orbit shape (this.orbit.subsets was just regenerated above), fade the old set out and the
   * new set in, then dispose the old set. New objects inherit the outgoing object's *current*
   * position/rotation (not the spawn formula) so there's no additional depth/rotation jump on
   * top of the shape change. Up to MAX_CROSSFADE_GENERATIONS generations can be alive at once,
   * each fading out independently, matching OrbitLayer's particle crossfade.
   */
  private startOrbitFade = (depthShift: number, scaleFactor: number): void => {
    // Adding a new generation would exceed the cap -- force-finish the oldest still-fading
    // one(s) immediately to make room, rather than growing the list unbounded.
    while (this.orbitFades.length >= MAX_CROSSFADE_GENERATIONS - 1) {
      this.finalizeOutgoingOrbitFade(this.orbitFades.shift()!)
    }

    // It may still be mid-fade-in itself -- snap to full opacity before demoting it to an
    // outgoing generation, so its own fade-out starts from fully visible instead of jumping
    // from wherever its fade-in had gotten to.
    this.setObjectsOpacity(this.objects, 1)

    const outgoing = this.objects
    const sharedGeometries = new Map<number, THREE.BufferGeometry>()
    const incoming: ParticleSystem[] = outgoing.map((obj, index) => {
      const geometry = this.sharedGeometry(sharedGeometries, obj.mySubset, index)
      const sprite = acquireSpriteTexture(getResolvedSpriteUrl(obj.mySpriteUrl))
      const material = new THREE.PointsMaterial({
        size: this.particleSize,
        map: sprite,
        blending: THREE.AdditiveBlending,
        depthTest: false,
        transparent: true,
        opacity: 0,
        vertexColors: true
      })
      material.onBeforeCompile = holdNearTunnel

      const particles: ParticleSystem = Object.assign(new THREE.Points(geometry, material), {
        myMaterial: material,
        myLevel: obj.myLevel,
        mySubset: obj.mySubset,
        mySpriteUrl: obj.mySpriteUrl,
        needsUpdate: 0,
      })
      particles.position.copy(obj.position)
      particles.position.z += depthShift
      particles.rotation.z = obj.rotation.z
      this.colorize(particles, obj.mySubset)
      this.scene.add(particles)
      return particles
    })

    this.objects = incoming
    this.orbitIncomingElapsedMs = 0
    this.orbitFades.push({ outgoing, elapsedMs: 0, durationMs: getParticleCrossfadeDurationMs(), scaleFactor })
  }

  private advanceOrbitFade = (deltaTime: number): void => {
    const incomingDurationMs = getParticleCrossfadeDurationMs()
    if (this.orbitIncomingElapsedMs < incomingDurationMs) {
      this.orbitIncomingElapsedMs = Math.min(incomingDurationMs, this.orbitIncomingElapsedMs + deltaTime)
      this.setObjectsOpacity(this.objects, this.orbitIncomingElapsedMs / incomingDurationMs)
    }

    this.orbitFades = this.orbitFades.filter((fade) => {
      fade.elapsedMs += deltaTime
      const t = Math.min(1, fade.elapsedMs / fade.durationMs)
      this.setObjectsOpacity(fade.outgoing, 1 - t)
      if (t < 1) return true
      this.finalizeOutgoingOrbitFade(fade)
      return false
    })
  }

  private finalizeOutgoingOrbitFade = (fade: OrbitFade): void => {
    fade.outgoing.forEach((obj) => {
      this.scene.remove(obj)
      obj.geometry.dispose()
      this.disposeMaterial(obj.myMaterial)
    })
  }

  private setObjectsOpacity = (objects: ParticleSystem[], opacity: number): void => {
    objects.forEach((obj) => {
      obj.myMaterial.opacity = opacity
    })
  }

  /** `kick` bends a smooth type's knobs for the beat kick (see OrbitType.kick), without touching the config. */
  generateOrbit(kick = 0): void {
    this.prepareOrbit()

    const scale_factor_l = this.sections.user.scaleFactor.value
    const type = getOrbitType(this.sections.orbit.kind.value)
    const knobs = { a, b, c, d, e }
    const params = kick !== 0 && type.kick ? type.kick(knobs, kick) : knobs
    this.orbit.drawn = type.drawn?.(params, this.particlesPerLayer) ?? this.particlesPerLayer

    let xMin = 0; let xMax = 0; let yMin = 0; let yMax = 0

    // The active orbit type places every point; the bounds it covers decide the scale that fits it on screen.
    type.generate(params, this.layers, this.particlesPerLayer, (s, i, x, y) => {
      const point = this.orbit.subsets[s]![i]!
      point.x = x
      point.y = y
      if (x < xMin) { xMin = x }
      else if (x > xMax) { xMax = x }
      if (y < yMin) { yMin = y }
      else if (y > yMax) { yMax = y }
    })

    // A centered type keeps its center on the origin and one scale on both axes, so a tunnel stays round and on the camera's axis; the
    // others are stretched to fill the box, as Hopalong always was.
    const reach = Math.max(-xMin, xMax, -yMin, yMax)
    const centered = type.centered === true && reach > 0
    const scaleX = centered ? scale_factor_l / reach : 2 * scale_factor_l / (xMax - xMin)
    const scaleY = centered ? scale_factor_l / reach : 2 * scale_factor_l / (yMax - yMin)
    const offsetX = centered ? 0 : -scaleX * xMin - scale_factor_l
    const offsetY = centered ? 0 : -scaleY * yMin - scale_factor_l

    this.orbit.xMin = xMin
    this.orbit.yMin = yMin
    this.orbit.xMax = xMax
    this.orbit.yMax = yMax
    this.orbit.scaleX = scaleX
    this.orbit.scaleY = scaleY

    for (let s = 0; s < this.layers; s++) {
      const currentSubset = this.orbit.subsets[s]!
      for (let i = 0; i < this.particlesPerLayer; i++) {
        currentSubset[i]!.vertex.setX(scaleX * currentSubset[i]!.x + offsetX)
        currentSubset[i]!.vertex.setY(scaleY * currentSubset[i]!.y + offsetY)
      }
    }
  }

  /** How far the kick bends the shape right now (signed, see OrbitType.kick). */
  private kickAmount = (): number => this.kick * this.kickSign * this.kickScale * KICK_DEPTH

  /**
   * A smooth type's live morph, every frame: the knobs apply as they move (not on the 250 ms poll), and a Switcheroo beat kicks the shape
   * (Golden: off the golden angle), alternating sides, then lets it ease back, so each beat curls or unwinds the arms and they settle again.
   * The kick is as strong as the travel is fast (`finalSpeed`, Speed × the music's multiplier), so a slow dive bends gently.
   */
  private morph = (deltaTime: number, beat: boolean, finalSpeed: number): void => {
    if (beat) {
      this.kick = 1
      this.kickSign = -this.kickSign
      this.kickScale = kickStrength(finalSpeed)
    }
    const wasKicking = this.kick > 0
    this.kick = this.kick * Math.exp(-deltaTime / KICK_EASE_MS)
    if (this.kick < KICK_REST) this.kick = 0
    if (wasKicking) {
      this.generateOrbit(this.kickAmount())
      this.reshapeInPlace()
      return
    }
    this.updateOrbit()
  }

  /**
   * Writes the current orbit into every system's buffer at once, no crossfade: how a smooth type follows its knobs and the beat kick. Each
   * shared geometry is uploaded once.
   */
  private reshapeInPlace = (): void => {
    const written = new Set<THREE.BufferGeometry>()
    this.objects.forEach((obj) => {
      if (written.has(obj.geometry)) return
      written.add(obj.geometry)
      const currentSubset = this.orbit.subsets[obj.mySubset]!
      const posArray = obj.geometry.attributes.position!.array as Float32Array
      for (let i = 0; i < this.particlesPerLayer; i++) {
        posArray[i * 3] = currentSubset[i]!.vertex.x
        posArray[i * 3 + 1] = currentSubset[i]!.vertex.y
      }
      obj.geometry.attributes.position!.needsUpdate = true
      obj.geometry.setDrawRange(0, this.orbit.drawn)
    })
  }

  prepareOrbit(): void {
    this.updateOrbitParams()
    this.orbit.xMin = 0
    this.orbit.xMax = 0
    this.orbit.yMin = 0
    this.orbit.yMax = 0
  }

  updateOrbitParams(): void {
    a = this.sections.orbit.a.value
    b = this.sections.orbit.b.value
    c = this.sections.orbit.c.value
    d = this.sections.orbit.d.value
    e = this.sections.orbit.e.value
  }

  setLights(): void {
    this.lights[0] = new THREE.PointLight(0xffffff, 0.2, 0)
    this.lights[1] = new THREE.PointLight(0xffffff, 0.2, 0)
    this.lights[2] = new THREE.PointLight(0xffffff, 0.2, 0)

    this.lights[0]!.position.set(0, 200, 0)
    this.lights[1]!.position.set(100, 200, 100)
    this.lights[2]!.position.set(-100, -200, -100)

    this.scene.add(this.lights[0]!)
    this.scene.add(this.lights[1]!)
    this.scene.add(this.lights[2]!)
  }

  destroyVisualization(): void {
    if (this.updateInterval !== undefined) clearInterval(this.updateInterval)
    this.disposeScene(this.scene)
  }

  /** Stops this visualizer from reacting to further config changes -- called on the outgoing
   * side of a crossfade, which should only fade out, not reshape itself around whatever preset
   * is now live in window.config. Also resolves any in-progress orbit-shape fade immediately:
   * once OrbitLayer starts driving this visualizer's overall opacity as a single outgoing
   * generation, an unrelated inner fade still animating individual objects' opacity would fight
   * it for control of the same materials. */
  freezeConfig = (): void => {
    this.frozen = true
    if (this.updateInterval !== undefined) {
      clearInterval(this.updateInterval)
      this.updateInterval = undefined
    }
    if (this.orbitFades.length > 0) {
      this.setObjectsOpacity(this.objects, 1)
      this.orbitFades.forEach((fade) => this.finalizeOutgoingOrbitFade(fade))
      this.orbitFades = []
    }
  }

  disposeScene(scene: THREE.Scene): void {
    scene.traverse((object) => {
      if (
        object instanceof THREE.Mesh
        || object instanceof THREE.Points
        || object instanceof THREE.Line
        || object instanceof THREE.LineSegments
      ) {
        object.geometry?.dispose()
        const mat = object.material
        if (Array.isArray(mat)) {
          mat.forEach((m) => this.disposeMaterial(m))
        } else if (mat) {
          this.disposeMaterial(mat)
        }
      }
    })
  }

  private disposeMaterial(material: THREE.Material): void {
    for (const v of Object.values(material)) {
      if (v instanceof THREE.Texture) {
        releaseSpriteTexture(v)
      }
    }
    material.dispose()
  }
}
