import * as THREE from 'three'
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest'

import type { BlendMode, LayersConfigSection } from '../../config/configDefaults'
import { configDefaults } from '../../config/configDefaults'
import { BLEND_CODES, regionWeights } from './composite.glsl'
import { LayerCompositor } from './compositor'
import type { Layer } from './layer'
import { FULL_CROP } from './video-crop'

vi.mock('../../config/visualizer.config', async (original) => ({ ...(await original<object>()), getParticleCrossfadeDurationMs: (): number => 1000 }))

const FRAME_MS = 100
const MASK = { mask: new THREE.Texture(), strength: 1, clip: null, crop: FULL_CROP }
const PEOPLE = regionWeights('people', true)

const videoMeta = (isOn: boolean): LayersConfigSection['meta'] => {
  const { meta } = configDefaults.layers
  const { video } = meta
  return { ...meta, video: { ...video, region: 'people', enabled: { ...video.enabled, value: isOn }, opacity: { ...video.opacity, value: 1 } } }
}

let mask: typeof MASK | null
let isMaskStarting: boolean
let isCovered: boolean
let isFadingOut: boolean
let compositor: LayerCompositor

/** Draws frames and returns the Video layer's opacity and region in the last one, or null when it was not drawn. */
const draw = (isOn = true, frames = 1): { opacity: number; region: number[] } | null => {
  for (let frame = 0; frame < frames; frame++) compositor.renderLayers(FRAME_MS, Object.create(null), ['video'], videoMeta(isOn))
  const { material } = compositor.getScene().children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  const { uCount, uOpacity, uRegion } = material.uniforms
  return uCount?.value === 0 ? null : { opacity: uOpacity?.value[0], region: uRegion?.value[0].toArray() }
}

beforeEach(() => {
  mask = null
  isMaskStarting = false
  isCovered = false
  isFadingOut = false
  const renderer = { getDrawingBufferSize: (size: THREE.Vector2) => size.set(4, 4) } as unknown as THREE.WebGLRenderer
  const layer = { render: vi.fn(), resize: vi.fn(), dispose: vi.fn(), isFadingOut: () => isFadingOut } as unknown as Layer
  compositor = new LayerCompositor(renderer, new Map([['video', layer]]), {
    isJoined: () => true,
    getPersonMask: () => mask,
    isMaskStarting: () => isMaskStarting,
    isCovered: () => isCovered,
  })
})

describe('a layer with a region coming in', () => {
  it('waits for the mask, then fades in with its region from the first frame', () => {
    isMaskStarting = true
    expect(draw(true, 5)).toBeNull()
    mask = MASK
    isMaskStarting = false
    expect(draw()).toEqual({ opacity: 0.1, region: PEOPLE })
    expect(draw(true, 9)).toMatchObject({ opacity: expect.closeTo(1), region: PEOPLE })
  })

  it('does the same when it is switched off and on again', () => {
    mask = MASK
    draw(true, 10)
    expect(draw(false, 11)).toBeNull()
    mask = null
    isMaskStarting = true
    expect(draw(true, 3)).toBeNull()
    mask = MASK
    isMaskStarting = false
    expect(draw()).toEqual({ opacity: 0.1, region: PEOPLE })
  })

  it('comes in as Everywhere when there will be no mask', () => {
    isMaskStarting = true
    expect(draw()).toBeNull()
    isMaskStarting = false
    expect(draw()).toEqual({ opacity: 0.1, region: regionWeights('people', false) })
  })

  it('does not wait behind the loading screen, which waits for the mask itself', () => {
    isMaskStarting = true
    isCovered = true
    expect(draw()).not.toBeNull()
  })
})

describe('a layer with a region already on screen', () => {
  it('stays there while a mask starts', () => {
    draw(true, 10)
    isMaskStarting = true
    expect(draw()).toMatchObject({ opacity: expect.closeTo(1) })
  })

  it('keeps its shape while its last clip fades out, even once the mask is gone', () => {
    mask = MASK
    draw(true, 10)
    isFadingOut = true
    mask = null
    expect(draw(true, 5)).toEqual({ opacity: expect.closeTo(0.5), region: PEOPLE })
  })
})

describe('a layer with a per-frame update', () => {
  it('is updated once a frame, drawn or not', () => {
    const renderer = { getDrawingBufferSize: (size: THREE.Vector2) => size.set(4, 4) } as unknown as THREE.WebGLRenderer
    const layer = { render: vi.fn(), update: vi.fn(), resize: vi.fn(), dispose: vi.fn() }
    const stack = new LayerCompositor(renderer, new Map([['video', layer]]))
    const { meta } = configDefaults.layers
    const metaAt = (opacity: number): LayersConfigSection['meta'] => (
      { ...meta, video: { ...meta.video, enabled: { ...meta.video.enabled, value: true }, opacity: { ...meta.video.opacity, value: opacity } } }
    )
    for (let frame = 0; frame < 3; frame++) stack.renderLayers(FRAME_MS, Object.create(null), ['video'], metaAt(0))
    expect([layer.update.mock.calls.length, layer.render.mock.calls.length]).toEqual([3, 0])
    expect(layer.update).toHaveBeenLastCalledWith(FRAME_MS)
    for (let frame = 0; frame < 3; frame++) stack.renderLayers(FRAME_MS, Object.create(null), ['video'], metaAt(1))
    expect([layer.update.mock.calls.length, layer.render.mock.calls.length]).toEqual([6, 3])
    // A layer that is not in the stack is left alone.
    stack.renderLayers(FRAME_MS, Object.create(null), [], metaAt(1))
    expect(layer.update).toHaveBeenCalledTimes(6)
  })
})

describe('the stack without one layer', () => {
  const size = (into: THREE.Vector2): THREE.Vector2 => into.set(4, 4)
  const layerOf = (): Layer => ({ render: vi.fn(), resize: vi.fn(), dispose: vi.fn() })
  const { meta } = configDefaults.layers
  const on = <Key extends 'video' | 'logo'>(key: Key): LayersConfigSection['meta'][Key] => ({ ...meta[key], enabled: { ...meta[key].enabled, value: true }, opacity: { ...meta[key].opacity, value: 1 } })
  const both: LayersConfigSection['meta'] = { ...meta, video: on('video'), logo: on('logo') }

  it('is drawn with that layer at no opacity, and leaves the frame as it was', () => {
    const seen: number[][] = []
    const logo = layerOf()
    const video = layerOf()
    const stack: LayerCompositor = new LayerCompositor({
      getDrawingBufferSize: size,
      setRenderTarget: vi.fn(),
      render: (scene: THREE.Scene) => seen.push([...(scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms.uOpacity?.value as number[]]),
    } as unknown as THREE.WebGLRenderer, new Map([['video', video], ['logo', logo]]), { isJoined: () => true })
    for (let frame = 0; frame < 30; frame++) stack.renderLayers(FRAME_MS, Object.create(null), ['video', 'logo'], both)
    const target = new THREE.WebGLRenderTarget(4, 4)
    stack.renderWithout(logo, target)
    stack.composite()
    const [without, after] = seen
    expect(without?.filter((opacity) => opacity > 0)).toHaveLength(1)
    expect(after?.filter((opacity) => opacity > 0)).toHaveLength(2)
    // A layer that is not drawn leaves the frame whole.
    stack.renderWithout(layerOf(), target)
    expect(seen[2]).toEqual(after)
  })

  it('hands out the picture a layer drew this frame, and none for one that was not drawn', () => {
    const logo = layerOf()
    const stack = new LayerCompositor({ getDrawingBufferSize: size } as unknown as THREE.WebGLRenderer, new Map([['logo', logo]]), { isJoined: () => true })
    expect(stack.getPictureOf(logo)).toBeNull()
    for (let frame = 0; frame < 30; frame++) stack.renderLayers(FRAME_MS, Object.create(null), ['logo'], both)
    expect(stack.getPictureOf(logo)).toBeInstanceOf(THREE.Texture)
    expect(stack.getPictureOf(layerOf())).toBeNull()
  })
})

describe('a layer\'s spill', () => {
  const spill = new THREE.Texture()
  let hasSpill: boolean
  let spilling: LayerCompositor

  const materialOf = (): THREE.ShaderMaterial => (spilling.getScene().children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material
  const drawSpill = (): void => spilling.renderLayers(FRAME_MS, Object.create(null), ['video'], videoMeta(true))

  beforeEach(() => {
    hasSpill = true
    const renderer = { getDrawingBufferSize: (size: THREE.Vector2) => size.set(4, 4), compileAsync: async () => undefined } as unknown as THREE.WebGLRenderer
    const layer = { render: vi.fn(), resize: vi.fn(), dispose: vi.fn(), getRegionSpill: () => (hasSpill ? spill : null) } as unknown as Layer
    spilling = new LayerCompositor(renderer, new Map([['video', layer]]), { isJoined: () => true })
  })

  it('draws with the plain program until the spill\'s has compiled', async () => {
    drawSpill()
    const plain = materialOf()
    expect(plain.uniforms.uSpill).toBeUndefined()
    await spilling.compileSpill()
    drawSpill()
    expect(materialOf()).not.toBe(plain)
    expect(materialOf().uniforms.uSpill?.value).toBe(spill)
    expect(materialOf().uniforms.uSpillSlot?.value).toBe(0)
    // The same picture otherwise: both programs read the same uniforms.
    expect(materialOf().uniforms.uOpacity).toBe(plain.uniforms.uOpacity)
  })

  it('goes back to the plain program on a frame without a spill', async () => {
    drawSpill()
    const plain = materialOf()
    await spilling.compileSpill()
    drawSpill()
    hasSpill = false
    drawSpill()
    expect(materialOf()).toBe(plain)
  })

  it('compiles the spill\'s program once', () => {
    expect(spilling.compileSpill()).toBe(spilling.compileSpill())
  })
})

describe('a layer that a preset leaves out or brings in', () => {
  const metaWith = (isOn: boolean, blendMode: BlendMode): LayersConfigSection['meta'] => {
    const { meta } = configDefaults.layers
    return { ...meta, fractal: { ...meta.fractal, blendMode, enabled: { ...meta.fractal.enabled, value: isOn }, opacity: { ...meta.fractal.opacity, value: 1 } } }
  }
  const make = (): { layer: { render: Mock; resize: Mock; dispose: Mock; onShown: Mock }; frame: (meta: LayersConfigSection['meta'], count?: number) => void; blend: () => number; stack: LayerCompositor } => {
    const renderer = { getDrawingBufferSize: (size: THREE.Vector2) => size.set(4, 4) } as unknown as THREE.WebGLRenderer
    const layer = { render: vi.fn(), resize: vi.fn(), dispose: vi.fn(), onShown: vi.fn() }
    const stack = new LayerCompositor(renderer, new Map([['fractal', layer]]), { isJoined: () => true })
    const frame = (meta: LayersConfigSection['meta'], count = 1): void => {
      for (let i = 0; i < count; i++) stack.renderLayers(FRAME_MS, Object.create(null), ['fractal'], meta)
    }
    const { material } = stack.getScene().children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
    return { layer, frame, stack, blend: () => material.uniforms.uBlend?.value[0] }
  }

  it('fades out with the blend mode it was on with', () => {
    const { frame, blend, stack } = make()
    frame(metaWith(true, 'screen'), 10)
    expect(blend()).toBe(BLEND_CODES.screen)
    frame(metaWith(false, 'mask'), 5)
    expect(stack.isShowing('fractal')).toBe(true)
    expect(blend()).toBe(BLEND_CODES.screen)
    frame(metaWith(false, 'mask'), 6)
    expect(stack.isShowing('fractal')).toBe(false)
    frame(metaWith(true, 'mask'))
    expect(blend()).toBe(BLEND_CODES.mask)
  })

  it('is told once, before its first draw, each time it starts to show', () => {
    const { layer, frame } = make()
    frame(metaWith(true, 'mask'), 10)
    expect(layer.onShown).toHaveBeenCalledTimes(1)
    expect(layer.onShown.mock.invocationCallOrder[0]).toBeLessThan(layer.render.mock.invocationCallOrder[0] ?? 0)
    // Back on before it was gone: it never stopped showing.
    frame(metaWith(false, 'mask'), 5)
    frame(metaWith(true, 'mask'), 10)
    expect(layer.onShown).toHaveBeenCalledTimes(1)
    frame(metaWith(false, 'mask'), 11)
    frame(metaWith(true, 'mask'))
    expect(layer.onShown).toHaveBeenCalledTimes(2)
  })
})
