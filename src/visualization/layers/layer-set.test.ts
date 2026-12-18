import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AppConfig, LayerId, configDefaults } from '../../config/configDefaults'
import { LayerSections, layerSections } from '../../config/layerSections'
import { HopalongVisualizer } from '../hopalong-visualizer'
import type { Layer } from './layer'
import { LayerSet, drawOrderOf } from './layer-set'

vi.mock('../../utils/textureCache', () => ({
  acquireSpriteTexture: (): THREE.Texture => new THREE.Texture(),
  releaseSpriteTexture: (): void => undefined,
}))
vi.mock('../../utils/spriteCache', () => ({ getResolvedSpriteUrl: (url: string): string => url }))

// A layer without GL: what a real one is to the set, plus the sections it was built with.
class FakeLayer implements Layer {
  constructor(readonly id: LayerId, readonly sections: LayerSections) {}

  render = (): void => undefined
  resize = (): void => undefined
  dispose = (): void => undefined
}

const build = (id: LayerId): FakeLayer => new FakeLayer(id, layerSections(id))

const makeSet = (): { set: LayerSet; built: LayerId[] } => {
  const built: LayerId[] = []
  const set = new LayerSet({ video: build, fractal: build, orbit: build, logo: build }, (id) => built.push(id))
  return { set, built }
}

describe('two layers of one type', () => {
  const second = structuredClone(configDefaults)
  second.particle.levels.value = 2
  second.particle.layers.value = 3
  second.particle.particlesPerLayer.value = 40
  second.orbit.a.value = 9
  const config: AppConfig = structuredClone(configDefaults)
  config.particle.levels.value = 4
  config.particle.layers.value = 1
  config.particle.particlesPerLayer.value = 40
  config.instances = { 'orbit-2': { orbit: second.orbit, particle: second.particle } }

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('window', { config })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  const sectionsIn = (set: LayerSet, id: LayerId): LayerSections => {
    const layer = set.layers.get(id)
    if (!(layer instanceof FakeLayer)) throw new Error(`${id} was not built`)
    return layer.sections
  }

  it('are built side by side and each reads its own sections, live', () => {
    const { set } = makeSet()
    set.sync(['orbit', 'orbit-2'])
    const first = sectionsIn(set, 'orbit')
    const other = sectionsIn(set, 'orbit-2')
    expect(first.orbit).toBe(config.orbit)
    expect(first.particle).toBe(config.particle)
    expect(other.orbit).toBe(second.orbit)
    expect(other.particle).toBe(second.particle)

    const moved = { ...second.orbit, a: { ...second.orbit.a, value: 3 } }
    window.config = { ...config, instances: { 'orbit-2': { orbit: moved } } }
    expect(other.orbit.a.value).toBe(3)
    expect(first.orbit.a.value).toBe(config.orbit.a.value)
    // One with no particle section of its own reads its type's.
    expect(other.particle).toBe(config.particle)
  })

  it('give the particle scene each its own shape', () => {
    const scenes = (['orbit', 'orbit-2'] as const).map((id) => new HopalongVisualizer(layerSections(id)))
    scenes.forEach((scene) => scene.init())
    expect(scenes.map(({ objects }) => objects.length)).toEqual([4, 6])
    expect(scenes.map(({ lastOrbitParams }) => lastOrbitParams.a)).toEqual([config.orbit.a.value, 9])
    scenes.forEach((scene) => scene.destroyVisualization())
  })

  it('gives what exists once to the front-most one that passes', () => {
    const { set } = makeSet()
    set.sync(['orbit', 'logo', 'orbit-2'])
    const isOrbit = (id: LayerId): boolean => id.startsWith('orbit')
    expect(set.frontMost(FakeLayer, isOrbit)?.id).toBe('orbit-2')
    expect(set.frontMost(FakeLayer, (id) => id === 'orbit')?.id).toBe('orbit')
    expect(set.frontMost(FakeLayer, () => false)).toBeNull()
  })
})

describe('LayerSet', () => {
  it('attaches a layer built ahead of its join without building it again', () => {
    const { set, built } = makeSet()
    set.sync(['orbit'])
    set.build('fractal')
    set.build('fractal')
    expect(built).toEqual(['orbit', 'fractal'])
    set.sync(['orbit', 'fractal'])
    expect(built).toEqual(['orbit', 'fractal'])
    expect(set.joinOrder).toEqual(['fractal', 'orbit'])
  })

  it('builds a layer when it joins the stack, logo first', () => {
    const { set, built } = makeSet()
    set.sync(['video', 'orbit', 'logo'])
    expect(built).toEqual(['logo', 'orbit', 'video'])
    set.sync(['video', 'orbit', 'logo', 'fractal'])
    expect(built).toEqual(['logo', 'orbit', 'video', 'fractal'])
    expect(set.joinOrder).toEqual(['logo', 'fractal', 'orbit', 'video'])
  })

  it('keeps a layer that left, so it fades out where it was and is not built again when it is back', () => {
    const { set, built } = makeSet()
    set.sync(['video', 'fractal', 'logo'])
    set.sync(['video', 'logo'])
    expect(set.drawOrder).toEqual(['video', 'fractal', 'logo'])
    set.sync(['video', 'logo', 'fractal'])
    expect(set.drawOrder).toEqual(['video', 'logo', 'fractal'])
    expect(built).toHaveLength(3)
  })

  it('does nothing while the order is the same one', () => {
    const { set } = makeSet()
    const order: LayerId[] = ['orbit']
    set.sync(order)
    const { drawOrder } = set
    set.sync(order)
    expect(set.drawOrder).toBe(drawOrder)
  })
})

describe('drawOrderOf', () => {
  it('keeps what left in front of the layer that was behind it', () => {
    expect(drawOrderOf(['logo', 'video', 'orbit', 'fractal'], ['logo', 'fractal'])).toEqual(['logo', 'video', 'orbit', 'fractal'])
    expect(drawOrderOf(['video', 'fractal', 'orbit', 'logo'], ['logo', 'orbit'])).toEqual(['logo', 'video', 'fractal', 'orbit'])
  })

  it('falls back to the default order when nothing stayed', () => {
    expect(drawOrderOf(['logo', 'fractal'], ['video', 'orbit'])).toEqual(['video', 'fractal', 'orbit', 'logo'])
    expect(drawOrderOf(['fractal'], ['orbit'])).toEqual(['fractal', 'orbit'])
  })

  it('leaves the order alone when the stack empties, and starts as the stack', () => {
    expect(drawOrderOf(['logo', 'video'], [])).toEqual(['logo', 'video'])
    expect(drawOrderOf([], ['logo', 'video'])).toEqual(['logo', 'video'])
  })
})
