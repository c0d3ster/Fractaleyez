import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import { AppConfig, configDefaults } from '../../config/configDefaults'
import { layerSections } from '../../config/layerSections'
import { OrbitLayer } from './orbit-layer'

// No GL and no network: sprites are plain textures.
vi.mock('../../utils/textureCache', () => ({
  acquireSpriteTexture: (): THREE.Texture => new THREE.Texture(),
  releaseSpriteTexture: (): void => undefined,
}))
vi.mock('../../utils/spriteCache', () => ({ getResolvedSpriteUrl: (url: string): string => url }))

const quiet: AudioSnapshot = { beat: { fresh: false, active: false, value: 0, energy: 0 }, energy: 0, energyAverage: 0, bands: [] }
const LEAN = 0.25

describe('OrbitLayer lean', () => {
  let layer: OrbitLayer
  let drawn: THREE.Scene[]
  let config: AppConfig

  beforeEach(() => {
    vi.useFakeTimers()
    config = structuredClone(configDefaults)
    config.particle.levels.value = 2
    config.particle.layers.value = 2
    config.particle.particlesPerLayer.value = 20
    ;(globalThis as unknown as { window: { config: AppConfig } }).window = { config }
    drawn = []
    const renderer = {
      setRenderTarget: () => undefined,
      setClearColor: () => undefined,
      clear: () => undefined,
      render: (scene: THREE.Scene) => void drawn.push(scene),
    }
    layer = new OrbitLayer(renderer as unknown as THREE.WebGLRenderer, layerSections('orbit'), new THREE.PerspectiveCamera())
  })

  afterEach(() => {
    layer.dispose()
    vi.useRealTimers()
  })

  const draw = (): THREE.Scene => {
    layer.render(new THREE.WebGLRenderTarget(4, 4), 16, quiet)
    const scene = drawn.at(-1)
    if (!scene) throw new Error('Nothing was drawn')
    return scene
  }

  it('draws the orbit tilted by the angle it was given, clockwise, and upright again at 0', () => {
    expect(draw().rotation.z).toBe(0)
    layer.setLean(LEAN)
    expect(draw().rotation.z).toBe(-LEAN)
    layer.setLean(0)
    expect(draw().rotation.z).toBe(0)
  })

  it('keeps the tilt through a Particle change, which draws a new scene with the old particles fading in it', () => {
    layer.setLean(LEAN)
    const before = draw()
    config.particle.particlesPerLayer.value = 30
    const after = draw()
    expect(after).not.toBe(before)
    expect(after.rotation.z).toBe(-LEAN)
  })
})
