import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import { AppConfig, configDefaults } from '../../config/configDefaults'
import { logoHeading } from '../../config/heading'
import { layerSections } from '../../config/layerSections'
import { countPresetLoad } from '../../config/presetLoads'
import { logoConfig } from '../../config/logo.config'
import { LogoLayer, looksDifferent } from './logo-layer'

const textures = new Map<string, THREE.Texture>()
let isLoaded = true
vi.mock('../../utils/textureCache', () => ({
  acquireSpriteTexture: (url: string): THREE.Texture => {
    const texture = textures.get(url) ?? new THREE.Texture()
    if (isLoaded) texture.image = { width: 100, height: 100 }
    textures.set(url, texture)
    return texture
  },
  releaseSpriteTexture: (): void => undefined,
}))
vi.mock('../../utils/spriteCache', () => ({ getResolvedSpriteUrl: (url: string): string => url }))
vi.mock('../../utils/opaqueBounds', async (original) => ({ ...(await original<object>()), loadImageShape: () => new Promise(() => undefined) }))
vi.mock('../../config/visualizer.config', async (original) => ({ ...(await original<object>()), getParticleCrossfadeDurationMs: (): number => 1000 }))

const FRAME_MS = 100
const quiet: AudioSnapshot = { beat: { fresh: false, active: false, value: 0, energy: 0 }, energy: 0, energyAverage: 0, bands: [] }
type Drawn = { size: number; opacity: number }

type Logo = { type: AppConfig['logo']['type']['value']; size: number; sprite?: string }
const configWith = ({ type, size, sprite = 'a.png' }: Logo): AppConfig => {
  const config = structuredClone(configDefaults)
  config.logo.type.value = type
  config.logo.size.value = size
  config.logo.threeD.value = false
  config.logo.sprite.value = [sprite]
  return config
}

let layer: LogoLayer
let drawn: Drawn[]

/** What a frame draws, in order: how big each logo is (as its Size) and how much of it shows. */
const frame = (count = 1): Drawn[] => {
  for (let i = 0; i < count; i++) {
    drawn = []
    layer.render(new THREE.WebGLRenderTarget(4, 4), FRAME_MS, quiet)
  }
  return drawn
}

const load = (logo: Logo): void => {
  window.config = configWith(logo)
  countPresetLoad()
}

beforeEach(() => {
  textures.clear()
  isLoaded = true
  ;(globalThis as unknown as { window: object }).window = { config: configWith({ type: 'spiral', size: 0.4 }), innerWidth: 800, innerHeight: 600 }
  const renderer = {
    autoClear: true,
    setRenderTarget: () => undefined,
    setClearColor: () => undefined,
    clear: () => undefined,
    clearDepth: () => undefined,
    getDrawingBufferSize: (size: THREE.Vector2) => size.set(800, 600),
    render: (scene: THREE.Scene, camera: THREE.PerspectiveCamera) => {
      scene.updateMatrixWorld(true)
      const height = new THREE.Vector3()
      let opacity = 0
      scene.traverseVisible((object) => {
        if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshBasicMaterial) || object.material.opacity <= 0) return
        opacity = Math.max(opacity, object.material.opacity)
        const root = object instanceof THREE.InstancedMesh ? object : object.parent
        height.setFromMatrixScale(root?.matrixWorld ?? new THREE.Matrix4())
      })
      const view = 2 * -(camera.children[0]?.position.z ?? 0) * Math.tan((camera.fov / 2) * (Math.PI / 180))
      drawn.push({ size: height.y / view / logoConfig.baseHeightFraction, opacity })
    },
  }
  layer = new LogoLayer(renderer as unknown as THREE.WebGLRenderer, layerSections('logo'))
})

afterEach(() => {
  layer.dispose()
  logoHeading.set(0)
})

describe('LogoLayer, from one preset to another', () => {
  it('fades the old logo out at its own size while the new one fades in at its own', () => {
    expect(frame(3)).toEqual([{ size: expect.closeTo(0.4), opacity: 1 }])
    load({ type: 'single', size: 1.5 })
    expect(frame()).toEqual([{ size: expect.closeTo(0.4), opacity: expect.closeTo(0.9) }, { size: expect.closeTo(1.5), opacity: expect.closeTo(0.1) }])
    expect(frame(4)).toEqual([{ size: expect.closeTo(0.4), opacity: expect.closeTo(0.5) }, { size: expect.closeTo(1.5), opacity: expect.closeTo(0.5) }])
    expect(frame(6)).toEqual([{ size: expect.closeTo(1.5), opacity: 1 }])
  })

  it('does the same between two looks of one Type', () => {
    load({ type: 'single', size: 0.5 })
    frame(12)
    load({ type: 'single', size: 1 })
    expect(frame(3)).toEqual([{ size: expect.closeTo(0.5), opacity: expect.closeTo(0.7) }, { size: expect.closeTo(1), opacity: expect.closeTo(0.3) }])
  })

  it('crossfades to the bearing of the new preset instead of turning the old logo to it', () => {
    load({ type: 'single', size: 0.5 })
    frame(12)
    load({ type: 'single', size: 0.5 })
    logoHeading.place(1)
    expect(frame()).toHaveLength(2)
    expect(logoHeading.angle).toBeCloseTo(1)
    // The same preset again, already where it starts.
    frame(12)
    load({ type: 'single', size: 0.5 })
    logoHeading.place(1)
    expect(frame()).toHaveLength(1)
  })

  it('follows a setting changed by hand at once, with no crossfade', () => {
    frame(3)
    window.config = configWith({ type: 'spiral', size: 0.8 })
    expect(frame()).toEqual([{ size: expect.closeTo(0.8), opacity: 1 }])
  })

  it('keeps the old logo until the image of the new one is there', () => {
    frame(3)
    isLoaded = false
    load({ type: 'single', size: 1.5, sprite: 'b.png' })
    expect(frame(15)).toEqual([{ size: expect.closeTo(0.4), opacity: 1 }])
    textures.get('b.png')!.image = { width: 100, height: 100 }
    expect(frame()).toEqual([{ size: expect.closeTo(0.4), opacity: expect.closeTo(0.9) }, { size: expect.closeTo(1.5), opacity: expect.closeTo(0.1) }])
  })

  it('shows only the new logo when it comes back from hidden', () => {
    frame(3)
    load({ type: 'single', size: 1.5 })
    layer.onShown()
    expect(frame()).toEqual([{ size: expect.closeTo(1.5), opacity: 1 }])
  })
})

describe('looksDifferent', () => {
  it('counts the Zoom and Bloom settings only for the Types that read them', () => {
    const single = configWith({ type: 'single', size: 1 }).logo
    const other = structuredClone(single)
    other.focusX.value = 0.1
    other.bloomCopies.value = 7
    other.spinSpeed.value = 2
    expect(looksDifferent(single, other)).toBe(false)
    const zoom = configWith({ type: 'zoom', size: 1 }).logo
    const elsewhere = structuredClone(zoom)
    elsewhere.focusX.value = 0.1
    expect(looksDifferent(zoom, elsewhere)).toBe(true)
  })
})
