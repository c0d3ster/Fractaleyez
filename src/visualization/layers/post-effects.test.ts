import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import { configDefaults } from '../../config/configDefaults'
import { setParticleCrossfadeDurationMs } from '../../config/visualizer.config'
import type { Mask } from '../person-mask/masks'

vi.mock('../../audio', () => ({
  audioAnalysis: {
    sectionTracker: { getState: () => ({ section: 'groove' }) },
    tempoTracker: { getPeriodMs: () => 500 },
    drumHits: { getRollHits: () => [] },
    snareRoll: { tick: () => null },
  },
}))
const auto = vi.hoisted(() => ({ dropsWave: false }))
vi.mock('../../automode', () => ({ autoMode: { kaleidoscope: () => null, dropShockwave: () => auto.dropsWave } }))

import { OUTLINE_PASS_INDEX, OutlineInput, PostEffects } from './post-effects'

const FRAME_MS = 50
const CROSSFADE_MS = 500
// A couple more than the fade takes.
const CROSSFADE_FRAMES = CROSSFADE_MS / FRAME_MS + 2
const SIZE = 16

type Drawn = { target: THREE.WebGLRenderTarget | null; material: THREE.Material | null }

let drawn: Drawn[] = []
let effects: PostEffects
let clock = 0

/** A renderer that only notes what was drawn into what: the composite's quad, or a pass's own material. */
const makeRenderer = (): THREE.WebGLRenderer => {
  let target: THREE.WebGLRenderTarget | null = null
  return Object.assign(Object.create(null), {
    autoClear: true,
    capabilities: { isWebGL2: true },
    shadowMap: { autoUpdate: true },
    getContext: () => ({ getContextAttributes: () => ({ alpha: false }), getExtension: () => null }),
    getDrawingBufferSize: (size: THREE.Vector2) => size.set(1920, 1080),
    getSize: (size: THREE.Vector2) => size.set(1920, 1080),
    getPixelRatio: () => 1,
    getClearColor: (color: THREE.Color) => color,
    getClearAlpha: () => 1,
    setClearColor: vi.fn(),
    setClearAlpha: vi.fn(),
    setSize: vi.fn(),
    clear: vi.fn(),
    getRenderTarget: () => target,
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => {
      target = next
    },
    render: (scene: THREE.Scene) => {
      const mesh = scene.children.find((child): child is THREE.Mesh => child instanceof THREE.Mesh)
      const material = mesh ? (Array.isArray(mesh.material) ? mesh.material[0] ?? null : mesh.material) : null
      drawn.push({ target, material })
    },
    compileAsync: vi.fn(async () => undefined),
  })
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

const cells: Mask = (() => {
  const data = new Uint8Array(SIZE * SIZE)
  for (let row = 4; row < 12; row++) data.fill(255, row * SIZE + 4, row * SIZE + 12)
  return { data, width: SIZE, height: SIZE }
})()

const audioOf = (fresh = false): AudioSnapshot => ({ energy: 8, energyAverage: 8, bands: [], beat: { fresh, active: fresh, value: fresh ? 1 : 0, energy: 24 } })

const people = (): typeof configDefaults.people => window.config.people

const outlineInput = (strength = 1): OutlineInput => ({ settings: people(), frame: { cells, isMirrored: true, strength, arrivedAt: clock, crop: { x: 0, y: 0, width: 1, height: 1 } } })

/** One frame, and what it drew. */
const frame = (input: OutlineInput = outlineInput(), fresh = false): Drawn[] => {
  clock += FRAME_MS
  drawn = []
  effects.render(audioOf(fresh), FRAME_MS, input)
  return drawn
}

const frames = (count: number, input?: () => OutlineInput): Drawn[] => {
  let last: Drawn[] = []
  for (let i = 0; i < count; i++) last = frame(input?.())
  return last
}

const isOutline = ({ material }: Drawn): boolean => material instanceof THREE.ShaderMaterial && 'uDistance' in material.uniforms

/** Both Glow settings' effect passes compiled, as they are once startup is over. */
const warmed = async (): Promise<void> => {
  await effects.compile(true)
  await effects.compile(false)
  await flush()
}

beforeEach(async () => {
  clock = 0
  drawn = []
  auto.dropsWave = false
  setParticleCrossfadeDurationMs(CROSSFADE_MS)
  const config = structuredClone(configDefaults)
  config.effects.glow.value = false
  config.effects.shockwave.value = false
  config.effects.kaleidoscope.value = false
  vi.stubGlobal('window', { setTimeout, clearTimeout, innerWidth: 1920, innerHeight: 1080, config })
  const composite = new THREE.Scene()
  composite.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial()))
  effects = new PostEffects(makeRenderer(), composite, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), () => ({ x: 0, y: 0 }))
  await warmed()
})

afterEach(() => {
  effects.dispose()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('PostEffects and the logo\'s outline effects', () => {
  // The logo's own section, as its layer hands it over.
  let logo: typeof configDefaults.logo
  beforeEach(() => {
    logo = structuredClone(configDefaults.logo)
  })
  const logoInput = (): OutlineInput => ({ settings: logo, frame: { cells, isMirrored: false, strength: 1, arrivedAt: clock, crop: { x: 0, y: 0, width: 1, height: 1 }, extent: 0.5 } })
  const both = (count: number): Drawn[] => {
    let last: Drawn[] = []
    for (let i = 0; i < count; i++) {
      clock += FRAME_MS
      drawn = []
      effects.render(audioOf(), FRAME_MS, outlineInput(), logoInput())
      last = drawn
    }
    return last
  }

  it('has no pass for them with every one off', () => {
    both(3)
    expect(effects.drawsLogoOutlines()).toBe(false)
    expect(drawn.some(isOutline)).toBe(false)
  })

  it('draws them in a pass of their own, after the people\'s', async () => {
    logo.glow.value = true
    both(1)
    await flush()
    expect(both(2).map(isOutline)).toEqual([false, true, false])
    expect(effects.drawsLogoOutlines()).toBe(true)
    expect(effects.drawsOutlines()).toBe(false)
    people().glow.value = true
    both(1)
    await flush()
    const drew = both(2)
    expect(drew.map(isOutline)).toEqual([false, true, true, false])
    // The people's first: it draws on the composite, and the logo's on what the people's drew.
    const [composite, peoplePass, logoPass] = drew
    const pictureOf = ({ material }: Drawn): unknown => material instanceof THREE.ShaderMaterial && material.uniforms.uPicture?.value
    expect(peoplePass && pictureOf(peoplePass)).toBe(composite?.target?.texture)
    expect(logoPass && pictureOf(logoPass)).toBe(peoplePass?.target?.texture)
  })

  it('lets the pass go once the last of them has faded out', async () => {
    logo.glow.value = true
    both(1)
    await flush()
    both(2)
    logo.glow.value = false
    both(Math.ceil(CROSSFADE_MS / FRAME_MS) + 2)
    expect(effects.drawsLogoOutlines()).toBe(false)
    expect(drawn.some(isOutline)).toBe(false)
  })
})

describe('PostEffects and the outline effects', () => {
  it('has no outline pass with every effect off, and draws the composite straight to the screen', () => {
    const drew = frames(3)
    expect(effects.hasOutlinePass()).toBe(false)
    expect(effects.drawsOutlines()).toBe(false)
    expect(drew).toHaveLength(1)
    expect(drew[0]?.target).toBeNull()
    expect(drew.some(isOutline)).toBe(false)
  })

  it('draws the outlines over the finished stack and before the regular effects', async () => {
    people().glow.value = true
    frame()
    await flush()
    const drew = frames(2)
    expect(effects.hasOutlinePass()).toBe(true)
    // The composite into a buffer, the outlines over it into the other, and the effect pass (the kaleidoscope's) to the screen.
    expect(drew).toHaveLength(3)
    expect(drew.map(isOutline)).toEqual([false, true, false])
    expect(drew[0]?.target).not.toBeNull()
    expect(drew[1]?.target).not.toBeNull()
    expect(drew[1]?.target).not.toBe(drew[0]?.target)
    expect(drew[2]?.target).toBeNull()
    // What the outline pass draws on is what the composite was drawn into.
    const outline = drew[1]?.material
    expect(outline instanceof THREE.ShaderMaterial && outline.uniforms.uPicture?.value).toBe(drew[0]?.target?.texture)
    expect(OUTLINE_PASS_INDEX).toBe(1)
  })

  it('goes through the effect pass for an outline alone, where it would otherwise take the short way', async () => {
    expect(frames(2)).toHaveLength(1)
    people().contours.value = true
    frame()
    await flush()
    frames(2)
    // Contours on but no beat yet: nothing to draw, so still the short way.
    expect(frames(1)).toHaveLength(1)
    expect(frame(outlineInput(), true).filter(isOutline)).toHaveLength(1)
  })

  it('draws them with Video at 0%: they are not part of any layer', async () => {
    people().glow.value = true
    window.config.layers.meta.video.opacity.value = 0
    frame()
    await flush()
    expect(frames(2).filter(isOutline)).toHaveLength(1)
  })

  it('draws none with nobody in the picture, or with Video off', async () => {
    people().glow.value = true
    frame()
    await flush()
    frames(CROSSFADE_FRAMES)
    expect(frame(outlineInput(0)).some(isOutline)).toBe(false)
    expect(frames(1).some(isOutline)).toBe(true)
    frames(CROSSFADE_FRAMES, () => ({ settings: null, frame: null }))
    expect(frames(1, () => ({ settings: null, frame: null })).some(isOutline)).toBe(false)
  })

  it('keeps the mask in use while an outline fades out, then lets go of the pass and everything in it', async () => {
    people().glow.value = true
    frame()
    await flush()
    frames(CROSSFADE_FRAMES)
    expect(effects.drawsOutlines()).toBe(true)
    people().glow.value = false
    frame()
    expect(effects.drawsOutlines()).toBe(true)
    expect(effects.hasOutlinePass()).toBe(true)
    frames(CROSSFADE_FRAMES)
    expect(effects.drawsOutlines()).toBe(false)
    expect(effects.hasOutlinePass()).toBe(false)
    expect(frames(1)).toHaveLength(1)
  })

  it('fires the people Shockwave on a detected beat, and not on the wave Auto sets off at a drop', async () => {
    people().shockwave.value = true
    frame()
    await flush()
    frames(CROSSFADE_FRAMES)
    // Auto's wave is the one in Effects: it goes through the effect pass, with no outline pass before it.
    auto.dropsWave = true
    expect(frame().some(isOutline)).toBe(false)
    auto.dropsWave = false
    expect(frame(outlineInput(), true).some(isOutline)).toBe(true)
  })

  it('makes the pass again when an effect comes back on', async () => {
    people().shockwave.value = true
    frame()
    await flush()
    people().shockwave.value = false
    frames(CROSSFADE_FRAMES)
    expect(effects.hasOutlinePass()).toBe(false)
    people().shockwave.value = true
    frame()
    await flush()
    frames(2)
    expect(frame(outlineInput(), true).filter(isOutline)).toHaveLength(1)
  })
})
