import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { configDefaults } from '../../config/configDefaults'
import { PersonTrail, TrailFrame } from './person-trail'
import { ECHO_COUNT, HISTORY_CAP } from './trail-history'
import { FULL_CROP } from './video-crop'

const FRAME_MS = 50
const CROSSFADE_MS = 500
const FADE_FRAMES = CROSSFADE_MS / FRAME_MS

type Draw = { frame: number; alpha: number | undefined; tint: number | undefined }

let draws: Draw[] = []
let trail: PersonTrail
let compileMore: (() => void) | null = null
let clock = 0
let frameCount = 0

/** A renderer that only notes what was drawn into what. */
const makeRenderer = (): THREE.WebGLRenderer => {
  return Object.assign(Object.create(null), {
    autoClear: true,
    getClearAlpha: () => 1,
    getClearColor: (color: THREE.Color) => color,
    setClearColor: vi.fn(),
    clear: vi.fn(),
    setRenderTarget: vi.fn(),
    render: (scene: THREE.Scene) => {
      const { material } = scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
      draws.push({ frame: frameCount, alpha: material.uniforms.uAlpha?.value, tint: material.uniforms.uTint?.value.w })
    },
    compileAsync: vi.fn(async () => undefined),
  })
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

const frameOf = (changes: Partial<TrailFrame> = {}): TrailFrame =>
  ({ picture: new THREE.Texture(), mask: new THREE.Texture(), isMirrored: true, strength: 1, arrivedAt: clock, source: '0:dancer.mp4', crop: FULL_CROP, ...changes })

/** Runs frames as the Video layer does: the fades move, then the trail is drawn. Each frame has a new mask unless `frame` says otherwise. */
const run = (frames: number, wanted: 'off' | 'smear' | 'echoes' | 'color', { hasPeople = true, frame = (): TrailFrame | null => frameOf(), length = 1 } = {}): boolean => {
  let drawn = false
  for (let i = 0; i < frames; i++) {
    clock += FRAME_MS
    frameCount++
    const next = hasPeople ? frame() : null
    trail.step(FRAME_MS, wanted, next !== null && next.strength > 0, CROSSFADE_MS)
    drawn = trail.draw(next, length)
  }
  return drawn
}

/** The pictures drawn into the trail's own finished picture in the last frame: one per echo, or the streak. */
const lastLayers = (): Draw[] =>
  draws.filter(({ frame, alpha }) => frame === frameCount && alpha !== undefined)

beforeEach(() => {
  draws = []
  clock = 0
  frameCount = 0
  compileMore = null
  vi.stubGlobal('window', { setTimeout, clearTimeout, config: structuredClone(configDefaults) })
  trail = new PersonTrail(makeRenderer(), () => new Promise<void>((resolve) => {
    compileMore = resolve
  }))
})

afterEach(() => {
  trail.dispose()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** A trail whose programs have compiled. */
const compiled = async (): Promise<void> => {
  trail.step(0, 'off', false, CROSSFADE_MS)
  trail.step(0, 'echoes', false, CROSSFADE_MS)
  compileMore?.()
  await flush()
}

describe('PersonTrail', () => {
  it('holds nothing and draws nothing while Trail is off', () => {
    expect(run(5, 'off')).toBe(false)
    expect(trail.isShowing()).toBe(false)
    expect(trail.getPictureCount()).toBe(0)
    expect(draws).toEqual([])
  })

  it('waits for its programs, and the compositor\'s, before it shows', async () => {
    run(3, 'smear')
    expect(trail.isShowing()).toBe(false)
    expect(draws).toEqual([])
    await flush()
    // Its own have compiled, the compositor's has not.
    run(1, 'smear')
    expect(trail.isShowing()).toBe(false)
    compileMore?.()
    await flush()
    run(1, 'smear')
    expect(trail.isShowing()).toBe(true)
  })

  it('fades in over the crossfade time', async () => {
    await compiled()
    run(2, 'smear')
    expect(lastLayers()[0]?.alpha).toBeCloseTo(2 / FADE_FRAMES)
    run(FADE_FRAMES, 'smear')
    expect(lastLayers()[0]?.alpha).toBe(1)
    expect(trail.getTexture()).not.toBeNull()
  })

  it('fades out with nobody in the picture, and comes back with them', async () => {
    await compiled()
    run(FADE_FRAMES, 'smear')
    run(2, 'smear', { hasPeople: false })
    expect(lastLayers()[0]?.alpha).toBeCloseTo(1 - 2 / FADE_FRAMES)
    expect(run(FADE_FRAMES, 'smear', { hasPeople: false })).toBe(false)
    expect(trail.getTexture()).toBeNull()
    // Still the trail that is set, so it keeps the mask in use for when someone walks in.
    expect(trail.isShowing()).toBe(true)
    expect(run(2, 'smear')).toBe(true)
  })

  it('fades out when it is turned off, then frees every picture', async () => {
    const dispose = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose')
    await compiled()
    run(FADE_FRAMES + 20, 'echoes')
    expect(trail.getPictureCount()).toBeGreaterThan(ECHO_COUNT)
    expect(run(2, 'off')).toBe(true)
    expect(trail.isShowing()).toBe(true)
    run(FADE_FRAMES - 4, 'off')
    const held = trail.getPictureCount()
    expect(dispose).not.toHaveBeenCalled()
    run(3, 'off')
    expect(trail.isShowing()).toBe(false)
    expect(trail.getPictureCount()).toBe(0)
    expect(dispose.mock.calls.length).toBeGreaterThanOrEqual(held)
    expect(trail.getTexture()).toBeNull()
  })

  it('takes one picture per new mask, and never more than its cap', async () => {
    await compiled()
    run(FADE_FRAMES, 'echoes')
    const before = trail.getPictureCount()
    // The same mask for ten frames.
    const same = frameOf()
    run(10, 'echoes', { frame: () => same })
    expect(trail.getPictureCount()).toBe(before)
    run(200, 'echoes')
    // The history, and the finished picture.
    expect(trail.getPictureCount()).toBeLessThanOrEqual(HISTORY_CAP + 1)
  })

  it('draws six echoes, the furthest back first and faintest', async () => {
    await compiled()
    run(60, 'echoes')
    const layers = lastLayers()
    expect(layers).toHaveLength(ECHO_COUNT)
    layers.slice(1).forEach(({ alpha }, i) => expect(alpha).toBeGreaterThan(layers[i]!.alpha ?? 1))
    expect(layers.every(({ tint }) => tint === 0)).toBe(true)
  })

  it('tints the Color echoes and leaves the others as they are', async () => {
    await compiled()
    run(60, 'color')
    const layers = lastLayers()
    expect(layers).toHaveLength(ECHO_COUNT)
    expect(layers.every(({ tint }) => (tint ?? 0) > 0)).toBe(true)
  })

  it('reaches back as far as Length says', async () => {
    await compiled()
    // 0.3 s of history: at Length 0.3 every echo has a picture (some share one), at Length 2 only the nearest does.
    run(8, 'echoes', { length: 2 })
    expect(lastLayers().length).toBe(1)
    run(1, 'echoes', { length: 0.3 })
    expect(lastLayers().length).toBeGreaterThan(1)
  })

  it('does not carry a trail over from one source to the next', async () => {
    await compiled()
    run(60, 'echoes')
    expect(lastLayers()).toHaveLength(ECHO_COUNT)
    draws = []
    run(1, 'echoes', { frame: () => frameOf({ source: '1:earth.mp4' }) })
    // Only the new source's first cutout was drawn: no echo of the old one.
    expect(lastLayers()).toEqual([])
    // The same file in another slot is another source too.
    run(20, 'echoes', { frame: () => frameOf({ source: '1:earth.mp4' }) })
    draws = []
    run(1, 'echoes', { frame: () => frameOf({ source: '2:earth.mp4' }) })
    expect(lastLayers()).toEqual([])
  })

  it('fades one kind out before the next comes in', async () => {
    await compiled()
    run(FADE_FRAMES, 'smear')
    run(2, 'echoes')
    // Still the streak, on its way out.
    expect(lastLayers()).toHaveLength(1)
    expect(lastLayers()[0]?.alpha).toBeCloseTo(1 - 2 / FADE_FRAMES)
    run(FADE_FRAMES + 30, 'echoes')
    expect(lastLayers().length).toBeGreaterThan(1)
  })

  it('is drawn as far as its picture is on screen', async () => {
    await compiled()
    run(FADE_FRAMES, 'smear')
    draws = []
    expect(trail.draw(frameOf(), 1, 0.25)).toBe(true)
    expect(draws.find(({ alpha }) => alpha !== undefined)?.alpha).toBeCloseTo(0.25)
    expect(trail.draw(frameOf(), 1, 0)).toBe(false)
    expect(trail.getTexture()).toBeNull()
  })

  it('brings back no ghost after a long time without being drawn', async () => {
    await compiled()
    run(60, 'echoes')
    // As at 0% opacity: the fades move on, nothing is drawn.
    trail.step(10_000, 'echoes', false, CROSSFADE_MS)
    draws = []
    run(1, 'echoes')
    expect(lastLayers()).toEqual([])
  })

  it('puts the renderer back as it found it', async () => {
    const renderer = makeRenderer()
    const other = new PersonTrail(renderer)
    other.step(0, 'smear', true, 0)
    await flush()
    other.step(FRAME_MS, 'smear', true, 0)
    expect(other.draw(frameOf(), 1)).toBe(true)
    other.drawOver(new THREE.WebGLRenderTarget(4, 4), frameOf())
    expect(renderer.autoClear).toBe(true)
    expect(vi.mocked(renderer.setClearColor).mock.calls.at(-1)?.[1]).toBe(1)
    other.dispose()
  })
})
