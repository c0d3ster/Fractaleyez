import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import { AppConfig, configDefaults } from '../../config/configDefaults'
import { userHeading } from '../../config/heading'
import { layerSections } from '../../config/layerSections'
import { countPresetLoad } from '../../config/presetLoads'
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
    // Hopalong starts each layer from a random point; fixed, so two orbits with the same knobs are the same.
    vi.spyOn(Math, 'random').mockReturnValue(0.4)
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
    vi.restoreAllMocks()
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

  /** The systems in the drawn scene that show, with where their first particle is. */
  const shownShapes = (scene: THREE.Scene): { opacity: number; x: number; count: number }[] =>
    scene.children.flatMap((child) => (child instanceof THREE.Points ? [{ opacity: child.material.opacity, x: child.geometry.attributes.position.getX(1), count: child.geometry.attributes.position.count }] : []))

  it('comes back from hidden in the orbit of the config, with nothing of the old one', () => {
    draw()
    config.orbit.a.value += 7
    // The orbit's own poll sees the change while the layer is hidden.
    vi.advanceTimersByTime(300)
    layer.onShown()
    const fresh = new OrbitLayer({} as THREE.WebGLRenderer, layerSections('orbit'), new THREE.PerspectiveCamera())
    const expected = (fresh as unknown as { visualizer: { objects: THREE.Points[] } }).visualizer.objects
    const shown = shownShapes(draw())
    expect(shown).toHaveLength(4)
    shown.forEach(({ opacity, x }, i) => {
      expect(opacity).toBe(1)
      expect(x).toBeCloseTo(expected[i]!.geometry.attributes.position!.getX(1), 5)
    })
    fresh.dispose()
  })

  it('comes back from hidden with the particles of the config, at full opacity', () => {
    draw()
    config.particle.particlesPerLayer.value = 30
    config.particle.levels.value = 3
    layer.onShown()
    const shown = shownShapes(draw())
    expect(shown).toHaveLength(6)
    expect(shown.every(({ opacity, count }) => opacity === 1 && count === 30)).toBe(true)
  })

  it('leaves the old particles where they are when a preset changes the orbit, the Scale and the bearing', () => {
    config.user.speed.value = 0
    config.user.rotationSpeed.value = 0
    config.user.scaleFactor.value = 1500
    const places = (scene: THREE.Scene): { z: number; turn: number }[] =>
      scene.children.flatMap((child) => (child instanceof THREE.Points && child.material.opacity > 0.9 ? [{ z: child.position.z, turn: child.rotation.z }] : []))
    draw()
    layer.onShown()
    const before = places(draw())
    expect(before).toHaveLength(4)
    config.orbit.a.value += 7
    config.user.scaleFactor.value = 800
    countPresetLoad()
    userHeading.set(1)
    expect(places(draw())).toEqual(before)
    userHeading.set(0)
  })
})
