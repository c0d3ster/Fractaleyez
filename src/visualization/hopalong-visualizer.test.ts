import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AudioSnapshot } from '../audioanalysis/audio-snapshot'
import { AppConfig, configDefaults } from '../config/configDefaults'
import { layerSections } from '../config/layerSections'
import { HopalongVisualizer } from './hopalong-visualizer'
import { holdNearTunnel } from './layers/tunnel-projection'
import { geometryGroupCount, isReshapedOnBeat } from './orbit-geometry-groups'

// No GL and no network: sprites are plain textures.
vi.mock('../utils/textureCache', () => ({
  acquireSpriteTexture: (): THREE.Texture => new THREE.Texture(),
  releaseSpriteTexture: (): void => undefined,
}))
vi.mock('../utils/spriteCache', () => ({ getResolvedSpriteUrl: (url: string): string => url }))

type TestWindow = { config: AppConfig }

const setConfig = (levels: number, layers: number, particlesPerLayer = 40): void => {
  const config = structuredClone(configDefaults)
  config.particle.levels.value = levels
  config.particle.layers.value = layers
  config.particle.particlesPerLayer.value = particlesPerLayer
  config.effects.switcheroo.value = true
  ;(globalThis as unknown as { window: TestWindow }).window = { config }
}

const beat: AudioSnapshot = { beat: { fresh: true, active: true, value: 1, energy: 1 }, energy: 0, energyAverage: 0, bands: [] }

const positionAttribute = (geometry: THREE.BufferGeometry): THREE.BufferAttribute => geometry.attributes.position as THREE.BufferAttribute

const positions = (geometry: THREE.BufferGeometry): number[] => Array.from(positionAttribute(geometry).array as Float32Array)

// The buffers are float32 (z is never written, so it stays 0), the orbit is float64.
const asBuffer = (subset: Array<{ vertex: THREE.Vector3 }>): number[] =>
  subset.flatMap(({ vertex }) => [vertex.x, vertex.y, vertex.z].map(Math.fround))

const uniqueGeometries = (viz: HopalongVisualizer): THREE.BufferGeometry[] => [...new Set(viz.objects.map((obj) => obj.geometry))]

// What each system's buffer looked like before the beat, copied, so a later change is visible even though geometries are shared.
const snapshot = (viz: HopalongVisualizer): number[][] => viz.objects.map((obj) => positions(obj.geometry))

const made: HopalongVisualizer[] = []
const build = (levels: number, layers: number): HopalongVisualizer => {
  setConfig(levels, layers)
  const viz = new HopalongVisualizer(layerSections('orbit'))
  viz.init()
  made.push(viz)
  return viz
}

describe('HopalongVisualizer geometry sharing', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    made.splice(0).forEach((viz) => viz.destroyVisualization())
    vi.useRealTimers()
  })

  it.each([[3, 3], [5, 4], [4, 5], [6, 2], [1, 3]])('builds one system per level and subset, on the planned number of geometries (levels %i, layers %i)', (levels, layers) => {
    const viz = build(levels, layers)
    expect(viz.objects).toHaveLength(levels * layers)
    expect(uniqueGeometries(viz)).toHaveLength(geometryGroupCount(levels, layers))
  })

  it('gives every system the positions of its own subset', () => {
    const viz = build(4, 3)
    viz.objects.forEach((obj) => {
      expect(positions(obj.geometry)).toEqual(asBuffer(viz.orbit.subsets[obj.mySubset]!))
    })
  })

  it.each([[3, 3], [5, 4], [4, 5]])('on a beat reshapes the systems at even indexes and leaves the others (levels %i, layers %i)', (levels, layers) => {
    const viz = build(levels, layers)
    const before = snapshot(viz)
    viz.update(16, beat)
    viz.objects.forEach((obj, index) => {
      const now = positions(obj.geometry)
      if (isReshapedOnBeat(index)) expect(now, `system ${index} reshaped`).toEqual(asBuffer(viz.orbit.subsets[obj.mySubset]!))
      else expect(now, `system ${index} untouched`).toEqual(before[index])
    })
  })

  it.each([[5, 4], [3, 3]])('uploads each shared buffer once per beat, not once per system, and only if a reshaped system uses it (levels %i, layers %i)', (levels, layers) => {
    const viz = build(levels, layers)
    const geometries = uniqueGeometries(viz)
    const versions = geometries.map((geometry) => positionAttribute(geometry).version)
    viz.update(16, beat)
    geometries.forEach((geometry, i) => {
      const reshaped = viz.objects.some((obj, index) => obj.geometry === geometry && isReshapedOnBeat(index))
      expect(positionAttribute(geometry).version - versions[i]!).toBe(reshaped ? 1 : 0)
    })
  })

  it('does not touch any buffer when Switcheroo is off', () => {
    const viz = build(4, 3)
    ;(globalThis as unknown as { window: TestWindow }).window.config.effects.switcheroo.value = false
    const before = snapshot(viz)
    viz.update(16, beat)
    expect(snapshot(viz)).toEqual(before)
  })
})

describe('HopalongVisualizer lean', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    made.splice(0).forEach((viz) => viz.destroyVisualization())
    vi.useRealTimers()
  })

  const quiet: AudioSnapshot = { beat: { fresh: false, active: false, value: 0, energy: 0 }, energy: 0, energyAverage: 0, bands: [] }
  const LEAN = 0.3

  /** How far each system is turned as it is drawn, in radians clockwise: its own turn under the scene's. */
  const drawnTurns = (viz: HopalongVisualizer): number[] => {
    viz.getScene().updateMatrixWorld(true)
    return viz.objects.map((obj) => {
      const { elements } = obj.matrixWorld
      return -Math.atan2(elements[1] ?? 0, elements[0] ?? 1)
    })
  }

  /** The smallest signed difference between two angles. */
  const turnBetween = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from))

  const buildWith = (rotationSpeed: number, cyclone = false): HopalongVisualizer => {
    const viz = build(3, 3)
    window.config.user.rotationSpeed.value = rotationSpeed
    window.config.effects.cyclone.value = cyclone
    window.config.effects.switcheroo.value = false
    return viz
  }

  it('tilts every system the same way and by the same angle, with Rotation at 0', () => {
    const viz = buildWith(0)
    const before = drawnTurns(viz)
    viz.setLean(LEAN)
    viz.update(16, quiet)
    drawnTurns(viz).forEach((turn, index) => expect(turnBetween(before[index] ?? 0, turn)).toBeCloseTo(LEAN, 6))
    viz.setLean(-LEAN)
    drawnTurns(viz).forEach((turn, index) => expect(turnBetween(before[index] ?? 0, turn)).toBeCloseTo(-LEAN, 6))
  })

  it('keeps the Rotation speed and adds the tilt to it', () => {
    const [plain, leaning] = [buildWith(2), buildWith(2)]
    leaning.setLean(LEAN)
    for (let frame = 0; frame < 30; frame++) {
      plain.update(16, quiet)
      leaning.update(16, quiet)
    }
    const [plainTurns, leaningTurns] = [drawnTurns(plain), drawnTurns(leaning)]
    // The spin has moved them, and the leaning ones are the same picture turned by the tilt.
    expect(plain.objects.some((obj) => Math.abs(obj.rotation.z) > 0.01)).toBe(true)
    leaningTurns.forEach((turn, index) => expect(turnBetween(plainTurns[index] ?? 0, turn)).toBeCloseTo(LEAN, 6))
  })

  it('never changes the turn each system has built up, or the bearing the Rotation dial draws', async () => {
    const { userHeading } = await import('../config/heading')
    const [plain, leaning] = [buildWith(2), buildWith(2)]
    leaning.setLean(LEAN)
    const bearings: number[][] = []
    for (let frame = 0; frame < 30; frame++) {
      plain.update(16, quiet)
      const plainBearing = userHeading.angle
      leaning.update(16, quiet)
      bearings.push([plainBearing, userHeading.angle])
    }
    expect(leaning.objects.map((obj) => obj.rotation.z)).toEqual(plain.objects.map((obj) => obj.rotation.z))
    bearings.forEach(([plainBearing, leaningBearing]) => expect(leaningBearing).toBe(plainBearing))
  })

  it('still follows a drag on the Rotation dial, by the angle that was dragged', async () => {
    const { userHeading } = await import('../config/heading')
    const viz = buildWith(0)
    viz.setLean(LEAN)
    viz.update(16, quiet)
    const before = drawnTurns(viz)
    userHeading.set(userHeading.angle + 0.5)
    viz.update(16, quiet)
    drawnTurns(viz).forEach((turn, index) => expect(turnBetween(before[index] ?? 0, turn)).toBeCloseTo(0.5, 6))
    expect(userHeading.angle).toBeCloseTo(userHeading.requested, 6)
  })

  it('leans all the systems the same way with Cyclone on, where some turn the other way', () => {
    const [plain, leaning] = [buildWith(2, true), buildWith(2, true)]
    leaning.setLean(LEAN)
    for (let frame = 0; frame < 30; frame++) {
      plain.update(16, quiet)
      leaning.update(16, quiet)
    }
    // Cyclone has them turning both ways.
    const own = plain.objects.map((obj) => obj.rotation.z)
    expect(own.some((turn) => turn > 0.01)).toBe(true)
    expect(own.some((turn) => turn < -0.01)).toBe(true)
    const plainTurns = drawnTurns(plain)
    drawnTurns(leaning).forEach((turn, index) => expect(turnBetween(plainTurns[index] ?? 0, turn)).toBeCloseTo(LEAN, 6))
  })

  it('draws every system with the near particles held out of the Tunnel bend, the ones a crossfade adds too', () => {
    const viz = buildWith(0)
    expect(viz.objects.every((obj) => obj.myMaterial.onBeforeCompile === holdNearTunnel)).toBe(true)
    window.config.user.scaleFactor.value += 100
    viz.update(16, quiet)
    expect(viz.getScene().children.filter((child) => child instanceof THREE.Points).length).toBeGreaterThan(viz.objects.length)
    expect(viz.objects.every((obj) => obj.myMaterial.onBeforeCompile === holdNearTunnel)).toBe(true)
  })

  it('is back to the plain picture once the tilt is 0', () => {
    const viz = buildWith(0)
    const before = drawnTurns(viz)
    viz.setLean(LEAN)
    viz.setLean(0)
    expect(viz.getScene().rotation.z).toBe(0)
    expect(drawnTurns(viz)).toEqual(before)
  })
})
