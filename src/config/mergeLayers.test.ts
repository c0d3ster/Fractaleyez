import { describe, it, expect } from 'vitest'
import { LayerPresence, applyRelativeOrder, mergeLayers, presentLayers } from './mergeLayers'
import { configDefaults } from './configDefaults'

const enabledOf = (l: ReturnType<typeof mergeLayers>): Record<string, boolean> =>
  Object.fromEntries(Object.entries(l.meta).map(([k, m]) => [k, m.enabled.value]))

const none: LayerPresence = { video: false, fractal: false, orbit: false, logo: false }

describe('presentLayers', () => {
  it('reads a layer as included when its sections are stored', () => {
    expect(presentLayers({ orbit: {}, logo: {} }, 0)).toEqual({ video: false, fractal: false, orbit: true, logo: true })
    expect(presentLayers({ particle: {}, fractal: { tour: 3 } }, 0)).toEqual({ video: false, fractal: true, orbit: true, logo: false })
  })

  it('keeps a stored video section even with no clips', () => {
    expect(presentLayers({ video: { clips: [] } }, 0).video).toBe(true)
    expect(presentLayers({}, 0).video).toBe(false)
    expect(presentLayers({ video: { clips: ['a.mp4'] } }, 1).video).toBe(true)
  })
})

describe('mergeLayers', () => {
  it('keeps a clipless video in the stack but off, unless the preset stores it on', () => {
    const present = { ...none, video: true, orbit: true }
    const off = mergeLayers(undefined, present, false)
    expect(enabledOf(off).video).toBe(false)
    expect(off.order).toContain('video')
    const on = mergeLayers({ meta: { video: { enabled: true } } }, present, false)
    expect(enabledOf(on).video).toBe(true)
    expect(enabledOf(mergeLayers(undefined, present, true)).video).toBe(true)
  })

  it('derives enabled from presence when the preset stores no layers section', () => {
    const out = mergeLayers(undefined, { ...none, orbit: true, fractal: true })
    expect(enabledOf(out)).toEqual({ video: false, fractal: true, orbit: true, logo: false })
    expect(out.order).toEqual(['fractal', 'orbit'])
    expect(out.meta.orbit.opacity.value).toBe(1)
    expect(out.meta.orbit.blendMode).toBe('screen')
    expect(out.meta.fractal.blendMode).toBe('mask')
  })

  it('falls back to orbit when a preset includes no layer at all', () => {
    expect(enabledOf(mergeLayers(undefined, none))).toEqual({ video: false, fractal: false, orbit: true, logo: false })
    expect(enabledOf(mergeLayers('nope', none)).orbit).toBe(true)
  })

  it('does not add orbit when another layer is included', () => {
    expect(enabledOf(mergeLayers({}, { ...none, video: true })).orbit).toBe(false)
  })

  it('lets a stored enabled flag from an older preset win over presence', () => {
    const out = mergeLayers({ meta: { orbit: { enabled: false }, logo: { enabled: true } } }, { ...none, orbit: true, video: true })
    expect(enabledOf(out)).toEqual({ video: true, fractal: false, orbit: false, logo: true })
  })

  it('reads opacity and blend mode for a layer, ignoring a bad blend mode', () => {
    const out = mergeLayers(
      { meta: { orbit: { opacity: 0.5, blendMode: 'mask' }, logo: { blendMode: 'nope' } } },
      { ...none, orbit: true, logo: true },
    )
    expect(out.meta.orbit.opacity.value).toBe(0.5)
    expect(out.meta.orbit.blendMode).toBe('mask')
    expect(out.meta.logo.blendMode).toBe(configDefaults.layers.meta.logo.blendMode)
    expect(out.meta.fractal.opacity.value).toBe(configDefaults.layers.meta.fractal.opacity.value)
  })

  it('reads every blend mode, including difference', () => {
    const out = mergeLayers({ meta: { video: { blendMode: 'difference' }, fractal: { blendMode: 'over' } } }, { ...none, video: true, fractal: true })
    expect(out.meta.video.blendMode).toBe('difference')
    expect(out.meta.fractal.blendMode).toBe('over')
  })

  it('reads each layer region, and loads an unknown or missing one as Everywhere', () => {
    const out = mergeLayers(
      { meta: { video: { region: 'people' }, fractal: { region: 'background' }, orbit: { region: 'crowd' }, logo: { opacity: 0.5 } } },
      { video: true, fractal: true, orbit: true, logo: true },
    )
    expect(Object.fromEntries(Object.entries(out.meta).map(([key, { region }]) => [key, region])))
      .toEqual({ video: 'people', fractal: 'background', orbit: 'everywhere', logo: 'everywhere' })
  })

  it('loads a preset from before regions with every layer on Everywhere', () => {
    expect(Object.values(mergeLayers(undefined, { ...none, orbit: true }).meta).every(({ region }) => region === 'everywhere')).toBe(true)
  })

  it('still reads the older item-object shape', () => {
    const out = mergeLayers(
      {
        order: ['logo', 'orbit', 'fractal', 'video'],
        meta: {
          video: { enabled: { value: false }, opacity: { value: 0.4 } },
          fractal: { enabled: { value: true } },
          orbit: { enabled: { value: true }, opacity: { value: 0.5 }, blendMode: 'mask' },
          logo: { enabled: { value: true } },
        },
      },
      { ...none, video: true },
    )
    expect(out.order).toEqual(['logo', 'orbit', 'fractal', 'video'])
    expect(enabledOf(out)).toEqual({ video: false, fractal: true, orbit: true, logo: true })
    expect(out.meta.video.opacity.value).toBe(0.4)
    expect(out.meta.orbit.opacity.value).toBe(0.5)
  })
})

describe('the stack a preset loads', () => {
  it('holds an included layer that is off, and not one the preset only marks as off', () => {
    const out = mergeLayers({ meta: { fractal: { enabled: false }, logo: { enabled: false } } }, { ...none, fractal: true, orbit: true })
    expect(out.order).toEqual(['fractal', 'orbit'])
    expect(out.meta.fractal.enabled.value).toBe(false)
  })

  it('holds a layer an older preset marks as on without storing its sections', () => {
    expect(mergeLayers({ meta: { logo: { enabled: true } } }, { ...none, orbit: true }).order).toEqual(['orbit', 'logo'])
  })

  it('is orbit alone for a preset with no layer, and empty for one saved with nothing in the stack', () => {
    expect(mergeLayers(undefined, none).order).toEqual(['orbit'])
    expect(mergeLayers({ meta: { orbit: { enabled: false } } }, none).order).toEqual([])
  })

  it('keeps the stored order of the layers it holds', () => {
    expect(mergeLayers({ order: ['logo', 'orbit'] }, { ...none, fractal: true, orbit: true, logo: true }).order).toEqual(['fractal', 'logo', 'orbit'])
    expect(mergeLayers({ order: ['logo', 'video', 'orbit', 'fractal'] }, { ...none, fractal: true, logo: true }).order).toEqual(['logo', 'fractal'])
  })
})

describe('applyRelativeOrder', () => {
  const base = ['video', 'fractal', 'orbit', 'logo'] as const

  it('reorders the listed layers among the slots they hold, leaving the others in place', () => {
    expect(applyRelativeOrder([...base], ['logo', 'orbit'])).toEqual(['video', 'fractal', 'logo', 'orbit'])
    expect(applyRelativeOrder(['video', 'fractal', 'orbit', 'logo'], ['orbit', 'video'])).toEqual(['orbit', 'fractal', 'video', 'logo'])
  })

  it('replaces the whole order when all layers are listed', () => {
    expect(applyRelativeOrder([...base], ['logo', 'orbit', 'fractal', 'video'])).toEqual(['logo', 'orbit', 'fractal', 'video'])
  })

  it('drops unknown and repeated keys, and keeps the base for anything unusable', () => {
    expect(applyRelativeOrder([...base], ['orbit', 'bogus', 'orbit', 'video'])).toEqual(['orbit', 'fractal', 'video', 'logo'])
    expect(applyRelativeOrder([...base], 'x')).toEqual([...base])
    expect(applyRelativeOrder([...base], [])).toEqual([...base])
  })
})
