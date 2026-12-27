import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import { configDefaults } from '../../config/configDefaults'
import type { Mask } from '../person-mask/masks'
import { outlineDistance } from '../person-mask/outline-distance'
import { MASK_UV, compositeFragmentShader } from './composite.glsl'
import { MAX_CONTOURS } from './outline-motion'
import { OutlineFrame, OutlineSettings, PersonOutlines } from './person-outlines'
import { outlineFragmentShader } from './person-outlines.glsl'
import { cropToFill, FULL_CROP } from './video-crop'

const FRAME_MS = 50
const CROSSFADE_MS = 500
const FADE_FRAMES = CROSSFADE_MS / FRAME_MS
const SIZE = 78
const SCREEN = { aspect: 16 / 9, height: 1080, crossfadeMs: CROSSFADE_MS }

let outlines: PersonOutlines
let finishCompile: (() => void) | null = null
let clock = 0

const makeRenderer = (): THREE.WebGLRenderer =>
  Object.assign(Object.create(null), {
    compileAsync: vi.fn(() => new Promise<void>((resolve) => {
      finishCompile = resolve
    })),
  })

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

/** A round person in the middle of a mask the model's size. */
const person = (radius = 0.25, aspect = SCREEN.aspect): Mask => {
  const data = new Uint8Array(SIZE * SIZE)
  for (let row = 0; row < SIZE; row++) {
    for (let column = 0; column < SIZE; column++) {
      const distance = Math.hypot(((column + 0.5) / SIZE - 0.5) * aspect, (row + 0.5) / SIZE - 0.5) - radius
      data[row * SIZE + column] = Math.max(0, Math.min(255, Math.round(128 - (distance / 0.03) * 127)))
    }
  }
  return { data, width: SIZE, height: SIZE }
}

const settingsOf = (on: Partial<Record<'contours' | 'shockwave' | 'glow' | 'disperse', boolean>> = {}, direction: 'out' | 'in' = 'out', reach = 25): OutlineSettings => {
  const people = structuredClone(configDefaults.people)
  people.contours.value = on.contours ?? false
  people.shockwave.value = on.shockwave ?? false
  people.glow.value = on.glow ?? false
  people.disperse.value = on.disperse ?? false
  people.contoursDirection.value = direction
  people.reach.value = reach
  return people
}

const audioOf = (beat: Partial<AudioSnapshot['beat']> = {}, energy = 8): AudioSnapshot =>
  ({ energy, energyAverage: energy, bands: [], beat: { fresh: false, active: false, value: 0, energy: 24, ...beat } })

const BEAT = audioOf({ fresh: true, active: true, value: 1 })
const cells = person()

type Run = {
  settings?: OutlineSettings | null
  /** The people found each frame. With `newMask` false every frame has the mask of the frame before. */
  frame?: Partial<OutlineFrame> | null
  newMask?: boolean
  audio?: AudioSnapshot
  aspect?: number
}

/** Runs frames as the pipeline does, and returns whether the last one had anything to draw. */
const run = (frames: number, { settings = settingsOf({ contours: true }), frame = {}, newMask = true, audio = audioOf(), aspect = SCREEN.aspect }: Run = {}): boolean => {
  let draws = false
  for (let i = 0; i < frames; i++) {
    if (newMask) clock += FRAME_MS
    const found = frame && { cells, isMirrored: true, strength: 1, arrivedAt: clock, crop: FULL_CROP, ...frame }
    draws = outlines.step(FRAME_MS, settings, found, audio, { ...SCREEN, aspect })
  }
  return draws
}

const uniform = <T>(name: string): T => (outlines.pass.fullscreenMaterial as THREE.ShaderMaterial).uniforms[name]!.value as T

const lines = (): { offset: number; halfWidth: number; alpha: number }[] =>
  uniform<THREE.Vector3[]>('uLines').slice(0, uniform<number>('uLineCount')).map(({ x, y, z }) => ({ offset: x, halfWidth: y, alpha: z }))

/** Outlines whose program has compiled, with `settings` on. */
const compiled = async (settings = settingsOf({ contours: true })): Promise<void> => {
  run(1, { settings })
  finishCompile?.()
  await flush()
}

beforeEach(() => {
  clock = 0
  finishCompile = null
  vi.stubGlobal('window', { setTimeout, clearTimeout, config: structuredClone(configDefaults) })
  outlines = new PersonOutlines(makeRenderer())
})

afterEach(() => {
  outlines.dispose()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('PersonOutlines', () => {
  it('shows nothing until its program has compiled, then fades in over the crossfade time', async () => {
    expect(run(5, { audio: BEAT })).toBe(false)
    expect(outlines.isShowing()).toBe(false)
    expect(outlines.getFieldCount()).toBe(0)
    finishCompile?.()
    await flush()
    run(1, { audio: BEAT })
    const first = lines()[0]?.alpha ?? 0
    expect(first).toBeGreaterThan(0)
    expect(first).toBeLessThan(0.2)
    run(FADE_FRAMES, { audio: BEAT })
    // The newest line, straight from the outline, at full strength.
    expect(lines().at(-1)?.alpha).toBeGreaterThan(0.8)
  })

  it('makes nothing new when a crop moves over the same mask, only on a new one', () => {
    const portrait = 390 / 844
    run(FADE_FRAMES)
    const settle = (focus: number): number => {
      run(1, { newMask: false, aspect: portrait, frame: { crop: cropToFill(16 / 9, portrait, focus) } })
      return outlines.getFieldCount()
    }
    const made = settle(0.4)
    expect([settle(0.41), settle(0.5), settle(0.63)]).toEqual([made, made, made])
    expect(uniform<THREE.Vector4>('uMaskCrop').x).toBeCloseTo(0.63 - portrait / (16 / 9) / 2)
  })

  it('does not start a compile, or anything else, with every effect off', () => {
    const renderer = makeRenderer()
    const idle = new PersonOutlines(renderer)
    expect(idle.step(FRAME_MS, settingsOf(), { cells, isMirrored: true, strength: 1, arrivedAt: 1, crop: FULL_CROP }, BEAT, SCREEN)).toBe(false)
    expect(renderer.compileAsync).not.toHaveBeenCalled()
    expect(idle.isShowing()).toBe(false)
    expect(idle.getFieldCount()).toBe(0)
    idle.dispose()
  })

  it('makes the distance once per new mask, not per frame', async () => {
    await compiled()
    run(4)
    const made = outlines.getFieldCount()
    expect(made).toBe(4)
    run(10, { newMask: false })
    expect(outlines.getFieldCount()).toBe(made)
    run(1)
    expect(outlines.getFieldCount()).toBe(made + 1)
  })

  it('makes it again when the screen changes shape, since it is measured in screen heights', async () => {
    await compiled()
    run(2)
    const made = outlines.getFieldCount()
    run(1, { newMask: false, aspect: 1 })
    expect(outlines.getFieldCount()).toBe(made + 1)
    expect(uniform<number>('uAspect')).toBe(1)
  })

  it('puts the distance in its texture, in screen heights, for a wide screen', async () => {
    await compiled()
    run(1)
    const texture = uniform<THREE.DataTexture>('uDistance')
    expect([texture.image.width, texture.image.height]).toEqual([SIZE, SIZE])
    expect(uniform<THREE.Vector2>('uFieldSize').toArray()).toEqual([SIZE, SIZE])
    expect(texture.magFilter).toBe(THREE.LinearFilter)
    const stored = Array.from(texture.image.data as Uint16Array, (half) => THREE.DataUtils.fromHalfFloat(half))
    const expected = outlineDistance(cells, SCREEN.aspect)
    const worst = stored.reduce((most, value, index) => Math.max(most, Math.abs(value - (expected[index] ?? 0))), 0)
    // A half float is finer than a screen pixel (1/1080 of the height), even a screen height away from the outline.
    expect(worst).toBeLessThan(0.0006)
    // The middle of the person is a quarter of the screen's height inside, and the corner is well outside.
    expect(stored[39 * SIZE + 39]).toBeCloseTo(-0.25, 1)
    expect(stored[0]).toBeGreaterThan(0.5)
  })

  it('reads the distance where the composite reads the mask, mirrored for the camera and not for a clip', async () => {
    expect(outlineFragmentShader).toContain(`vec2 at = ${MASK_UV};`)
    expect(compositeFragmentShader).toContain(`texture2D(uPersonMask, ${MASK_UV})`)
    await compiled()
    run(1, { frame: { isMirrored: true } })
    expect(uniform<boolean>('uMaskMirrored')).toBe(true)
    run(1, { frame: { isMirrored: false } })
    expect(uniform<boolean>('uMaskMirrored')).toBe(false)
  })

  it('starts one line per beat and none in silence', async () => {
    await compiled()
    run(FADE_FRAMES)
    expect(lines()).toHaveLength(0)
    expect(run(1)).toBe(false)
    expect(run(1, { audio: BEAT })).toBe(true)
    expect(lines()).toHaveLength(1)
    run(3)
    expect(lines()).toHaveLength(1)
    run(1, { audio: BEAT })
    expect(lines()).toHaveLength(2)
  })

  it('draws a louder beat thicker and brighter, each line in the next palette color', async () => {
    await compiled()
    run(FADE_FRAMES)
    run(1, { audio: audioOf({ fresh: true, value: 1, energy: 6 }) })
    run(1, { audio: audioOf({ fresh: true, value: 1, energy: 30 }) })
    const [quiet, loud] = lines()
    expect(loud?.halfWidth).toBeGreaterThan((quiet?.halfWidth ?? 0) * 1.5)
    expect(loud?.alpha).toBeGreaterThan((quiet?.alpha ?? 0) * 1.5)
    const [first, second] = uniform<THREE.Vector3[]>('uLineColors')
    expect(first?.equals(second ?? new THREE.Vector3())).toBe(false)
  })

  it('sends the lines out faster in louder music', async () => {
    const offsetAfter = async (energy: number): Promise<number> => {
      outlines.dispose()
      outlines = new PersonOutlines(makeRenderer())
      await compiled()
      run(FADE_FRAMES)
      run(1, { audio: audioOf({ fresh: true, value: 1 }, energy) })
      run(4, { audio: audioOf({}, energy) })
      return lines()[0]?.offset ?? 0
    }
    expect(await offsetAfter(30)).toBeGreaterThan((await offsetAfter(2)) * 3)
  })

  it('never has more than eight lines', async () => {
    await compiled()
    run(40, { audio: audioOf({ fresh: true, value: 1 }, 0) })
    expect(lines()).toHaveLength(MAX_CONTOURS)
  })

  it('closes the lines in on the body with In', async () => {
    await compiled(settingsOf({ contours: true }, 'in'))
    run(FADE_FRAMES, { settings: settingsOf({ contours: true }, 'in') })
    run(1, { settings: settingsOf({ contours: true }, 'in'), audio: BEAT })
    run(3, { settings: settingsOf({ contours: true }, 'in') })
    expect(lines()[0]?.offset).toBeLessThan(0)
  })

  it('bends the picture with Shockwave on a beat, and not between waves', async () => {
    const settings = settingsOf({ shockwave: true })
    await compiled(settings)
    run(FADE_FRAMES, { settings })
    expect(run(1, { settings })).toBe(false)
    expect(uniform<THREE.Vector3>('uWave').z).toBe(0)
    expect(run(1, { settings, audio: BEAT })).toBe(true)
    const start = uniform<THREE.Vector3>('uWave').clone()
    expect(start.z).toBeGreaterThan(0.02)
    run(2, { settings })
    const later = uniform<THREE.Vector3>('uWave')
    expect(later.x).toBeGreaterThan(start.x)
    expect(later.z).toBeLessThan(start.z)
    // The shader moves where the picture is read by that much, along the way the distance grows.
    expect(outlineFragmentShader).toMatch(/uv -= away \* ring \* uWave\.z/)
    expect(outlineFragmentShader).toContain('texture2D(uPicture, uv)')
    run(20, { settings })
    expect(run(1, { settings })).toBe(false)
  })

  it('pushes less toward the middle of an arm, where the way out turns around, so Shockwave does not tear it', () => {
    // An upright arm 0.06 screen heights wide. Across it the slope of the distance goes from -1 through 0 to 1, and the push goes with it.
    const data = new Uint8Array(SIZE * SIZE)
    for (let index = 0; index < data.length; index++) {
      const distance = Math.abs((((index % SIZE) + 0.5) / SIZE - 0.5) * SCREEN.aspect) - 0.03
      data[index] = Math.max(0, Math.min(255, Math.round(128 - (distance / 0.03) * 127)))
    }
    const field = outlineDistance({ data, width: SIZE, height: SIZE }, SCREEN.aspect)
    const cell = SCREEN.aspect / SIZE
    // As the shader takes it: the difference to the next cell, in screen heights per screen height.
    const slopeAt = (column: number): number => ((field[39 * SIZE + column + 1] ?? 0) - (field[39 * SIZE + column] ?? 0)) / cell
    expect(slopeAt(46)).toBeCloseTo(1, 1)
    expect(slopeAt(31)).toBeCloseTo(-1, 1)
    expect(Math.abs((slopeAt(38) + slopeAt(39)) / 2)).toBeLessThan(0.5)
    expect(outlineFragmentShader).toContain('slope / max(length(slope), 1.0)')
  })

  it('swells the Glow with the beat', async () => {
    const settings = settingsOf({ glow: true })
    await compiled(settings)
    run(FADE_FRAMES, { settings })
    expect(run(1, { settings })).toBe(true)
    const rest = uniform<THREE.Vector4>('uGlow').clone()
    run(1, { settings, audio: BEAT })
    const beat = uniform<THREE.Vector4>('uGlow').clone()
    run(1, { settings, audio: audioOf({ value: 0.4 }) })
    const fading = uniform<THREE.Vector4>('uGlow')
    expect(beat.w).toBeGreaterThan(rest.w * 2)
    expect(beat.x + beat.y + beat.z).toBeGreaterThan((rest.x + rest.y + rest.z) * 2)
    expect(fading.w).toBeLessThan(beat.w)
    expect(fading.w).toBeGreaterThan(rest.w)
  })

  it('draws all four at once', async () => {
    const settings = settingsOf({ contours: true, shockwave: true, glow: true, disperse: true })
    await compiled(settings)
    run(FADE_FRAMES, { settings })
    expect(run(1, { settings, audio: BEAT })).toBe(true)
    expect(lines()).toHaveLength(1)
    expect(uniform<THREE.Vector3>('uWave').z).toBeGreaterThan(0)
    expect(uniform<THREE.Vector4>('uGlow').w).toBeGreaterThan(0)
    // It starts at the outline, so it shows from the frame after the beat.
    run(1, { settings })
    expect(uniform<THREE.Vector4>('uDisperse').x).toBeGreaterThan(0)
  })

  it('breaks the person into pieces with Disperse on a beat, flying as far as the Reach at most, and has them whole before the next', async () => {
    const settings = settingsOf({ disperse: true }, 'out', 30)
    await compiled(settings)
    run(FADE_FRAMES, { settings })
    expect(run(1, { settings })).toBe(false)
    expect(uniform<THREE.Vector4>('uDisperse').x).toBe(0)
    run(1, { settings, audio: BEAT })
    expect(run(2, { settings })).toBe(true)
    const out = uniform<THREE.Vector4>('uDisperse').clone()
    expect(out.x).toBeGreaterThan(0.1)
    expect(out.x).toBeLessThanOrEqual(0.3)
    expect(out.z).toBeGreaterThan(0.005)
    expect(out.z).toBeLessThanOrEqual(0.4)
    expect(outlines.pass.wantsBehind).toBe(true)
    run(4, { settings })
    expect(uniform<THREE.Vector4>('uDisperse').x).toBeLessThan(out.x)
    // 500 ms after the beat, which is the next one at 120 BPM.
    expect(run(4, { settings })).toBe(false)
    expect(outlines.pass.wantsBehind).toBe(false)
    // A cell a piece has landed in shows the picture from back the way it flew, moved whole, and one a piece has left shows what is behind.
    expect(outlineFragmentShader).toContain('texture2D(uPicture, uv - outward * flight * vec2(1.0 / uAspect, 1.0))')
    expect(outlineFragmentShader).toContain('vec3 behind = texture2D(uBehind, uv).rgb;')
    // With nothing else behind them, a hole shows what is just outside the outline.
    expect(outlineFragmentShader).toContain('behind = texture2D(uPicture, uv + away * (0.015 - reach) * vec2(1.0 / uAspect, 1.0)).rgb;')
  })

  it('spreads in another pattern on each burst', async () => {
    const settings = settingsOf({ disperse: true })
    await compiled(settings)
    run(FADE_FRAMES, { settings })
    run(1, { settings, audio: BEAT })
    const first = uniform<THREE.Vector4>('uDisperse').y
    run(12, { settings })
    run(1, { settings, audio: BEAT })
    expect(uniform<THREE.Vector4>('uDisperse').y).not.toBe(first)
  })

  it('gives the Glow another color of the palette on each beat with Color Shift on, and its first color without', async () => {
    const settings = settingsOf({ glow: true })
    await compiled(settings)
    const shifted = (frames: number, audio: AudioSnapshot, colorShift: boolean): THREE.Vector3 => {
      for (let i = 0; i < frames; i++) {
        clock += FRAME_MS
        outlines.step(FRAME_MS, settings, { cells, isMirrored: true, strength: 1, arrivedAt: clock, crop: FULL_CROP }, audio, { ...SCREEN, colorShift })
      }
      const { x, y, z } = uniform<THREE.Vector4>('uGlow')
      return new THREE.Vector3(x, y, z).normalize()
    }
    const first = shifted(FADE_FRAMES, audioOf(), false)
    // A beat without Color Shift swells the Glow and leaves its color.
    shifted(1, BEAT, false)
    expect(shifted(30, audioOf(), false).distanceTo(first)).toBeLessThan(1e-6)
    shifted(1, BEAT, true)
    const second = shifted(30, audioOf(), true)
    expect(second.distanceTo(first)).toBeGreaterThan(0.05)
    // It holds between beats, and moves on again at the next.
    expect(shifted(10, audioOf(), true).distanceTo(second)).toBeLessThan(1e-6)
    shifted(1, BEAT, true)
    expect(shifted(30, audioOf(), true).distanceTo(second)).toBeGreaterThan(0.05)
    expect(shifted(1, audioOf(), false).distanceTo(first)).toBeLessThan(1e-6)
  })

  it('fades one effect out over the crossfade time while another stays', async () => {
    const both = settingsOf({ contours: true, glow: true })
    await compiled(both)
    run(FADE_FRAMES, { settings: both })
    run(1, { settings: both, audio: BEAT })
    const before = lines()[0]?.alpha ?? 0
    const glowOnly = settingsOf({ glow: true })
    run(FADE_FRAMES / 2, { settings: glowOnly })
    const half = lines()[0]?.alpha ?? 0
    expect(half).toBeGreaterThan(0)
    expect(half).toBeLessThan(before * 0.6)
    run(FADE_FRAMES / 2 + 1, { settings: glowOnly })
    expect(lines()).toHaveLength(0)
    expect(uniform<THREE.Vector4>('uGlow').w).toBeGreaterThan(0)
    expect(outlines.isShowing()).toBe(true)
    // Back on, it starts with no lines: the old ones are gone.
    run(1, { settings: both })
    expect(lines()).toHaveLength(0)
  })

  it('fades out with nobody in the picture, and back in when someone comes', async () => {
    const settings = settingsOf({ glow: true })
    await compiled(settings)
    run(FADE_FRAMES, { settings })
    const full = uniform<THREE.Vector4>('uGlow').x
    run(1, { settings, frame: { strength: 0.5 } })
    expect(uniform<THREE.Vector4>('uGlow').x).toBeCloseTo(full / 2, 6)
    expect(run(1, { settings, frame: { strength: 0 } })).toBe(false)
    expect(uniform<THREE.Vector4>('uGlow').w).toBe(0)
    expect(run(1, { settings, frame: { strength: 1 } })).toBe(true)
  })

  it('starts no line from an outline that nobody is in', async () => {
    await compiled()
    run(FADE_FRAMES)
    run(3, { frame: { strength: 0 }, audio: BEAT })
    run(1, { frame: { strength: 1 } })
    expect(lines()).toHaveLength(0)
  })

  it('fades out over the crossfade time when the mask is lost, and stops showing', async () => {
    const settings = settingsOf({ glow: true })
    await compiled(settings)
    run(FADE_FRAMES, { settings })
    const full = uniform<THREE.Vector4>('uGlow').x
    expect(run(FADE_FRAMES / 2, { settings, frame: null })).toBe(true)
    expect(uniform<THREE.Vector4>('uGlow').x).toBeCloseTo(full / 2, 6)
    expect(outlines.isShowing()).toBe(true)
    expect(run(FADE_FRAMES / 2 + 1, { settings, frame: null })).toBe(false)
    expect(outlines.isShowing()).toBe(false)
  })

  it('fades out when Video goes off, and keeps showing until it has', async () => {
    const settings = settingsOf({ contours: true, glow: true })
    await compiled(settings)
    run(FADE_FRAMES, { settings })
    run(FADE_FRAMES - 1, { settings: null })
    expect(outlines.isShowing()).toBe(true)
    run(2, { settings: null })
    expect(outlines.isShowing()).toBe(false)
  })

  it('reaches as far as the Reach says', async () => {
    const near = settingsOf({ glow: true }, 'out', 10)
    await compiled(near)
    run(FADE_FRAMES, { settings: near })
    const narrow = uniform<THREE.Vector4>('uGlow').w
    run(1, { settings: settingsOf({ glow: true }, 'out', 40) })
    expect(uniform<THREE.Vector4>('uGlow').w).toBeCloseTo(narrow * 4, 6)
  })

  it('makes no distance for a mask that comes while nothing shows', async () => {
    await compiled()
    run(FADE_FRAMES)
    run(FADE_FRAMES, { settings: settingsOf() })
    const made = outlines.getFieldCount()
    run(5, { settings: settingsOf() })
    expect(outlines.getFieldCount()).toBe(made)
  })

  it('lets go of its texture and its program when disposed', async () => {
    await compiled()
    run(2)
    const texture = uniform<THREE.DataTexture>('uDistance')
    const freedTexture = vi.fn()
    const freedProgram = vi.fn()
    texture.addEventListener('dispose', freedTexture)
    ;(outlines.pass.fullscreenMaterial as THREE.ShaderMaterial).addEventListener('dispose', freedProgram)
    outlines.dispose()
    expect(freedTexture).toHaveBeenCalledOnce()
    expect(freedProgram).toHaveBeenCalled()
    expect(outlines.isShowing()).toBe(false)
  })

  it('tells one pixel of the screen from its height, for the lines soft edge', async () => {
    await compiled()
    run(1)
    expect(uniform<number>('uPixel')).toBeCloseTo(1 / 1080, 9)
  })
})
