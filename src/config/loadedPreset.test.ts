import { describe, it, expect } from 'vitest'
import { configDefaults } from './configDefaults'
import { normalizeLoadedPreset, readPreset } from './loadedPreset'
import { toStoredConfig } from './storedConfig'

describe('readPreset', () => {
  it('reads the view start: camera inside Sway, bearing in radians', () => {
    const { config, start } = readPreset({ user: { sway: 220, cameraX: 900, cameraY: -40, bearing: 105 } })
    expect(config.user.sway.value).toBe(220)
    expect(start.camera).toEqual({ x: 220, y: -40 })
    expect(start.bearing).toBeCloseTo((105 * Math.PI) / 180)
  })

  it('starts centered and straight up when the preset stores neither', () => {
    expect(readPreset({}).start).toEqual({ camera: { x: 0, y: 0 }, bearing: 0, logoBearing: null, shape: null })
  })

  it('starts a logo at its stored bearing, facing front when it stores none', () => {
    expect(readPreset({ logo: { type: 'single', bearing: 40 } }).start.logoBearing).toBeCloseTo((40 * Math.PI) / 180)
    expect(readPreset({ logo: { type: 'single' } }).start.logoBearing).toBe(0)
  })

  it('starts the fractal on a shape picked by hand, checked against the map of its own Type', () => {
    const shapeOf = (fractal: Record<string, unknown>): unknown => readPreset({ fractal }).start.shape
    expect(shapeOf({ shapeRe: 0.4, shapeIm: 5 })).toBeNull()
    // Nebula, whose map runs to 8 folds.
    expect(shapeOf({ family: 8, shapeRe: 0.4, shapeIm: 5 })).toEqual({ re: 0.4, im: 5 })
    // A Type from a newer version draws as Classic, where the point would be another shape.
    expect(shapeOf({ family: 99, shapeRe: 0.4, shapeIm: 0.5 })).toBeNull()
    expect(shapeOf({ tour: 10 })).toBeNull()
  })

  it('gives a layer the preset does not have its defaults, the default clips included, and leaves it out of the stack', () => {
    const { config } = readPreset({ fractal: { tour: 10 } })
    expect(config.layers.order).toEqual(['fractal'])
    expect(config.fractal.tour.value).toBe(10)
    expect(config.orbit).toEqual(configDefaults.orbit)
    expect(config.particle).toEqual(configDefaults.particle)
    expect(config.logo).toEqual(configDefaults.logo)
    expect(config.video).toEqual(configDefaults.video)
    expect(config.layers.meta.video.enabled.value).toBe(false)
  })

  it('keeps an empty clip list a preset stores', () => {
    expect(readPreset({ fractal: {}, video: { clips: [] } }).config.video.clips).toEqual([])
  })
})

describe('logo Type', () => {
  const typeOf = (logo: unknown): string => normalizeLoadedPreset({ logo }).logo.type.value

  it('reads an older Zoom switch as the Type', () => {
    expect(typeOf({ zoom: true })).toBe('zoom')
    expect(typeOf({ zoom: false })).toBe('single')
  })

  it('reads the older full-item shape of the switch', () => {
    expect(typeOf({ zoom: { value: false } })).toBe('single')
  })

  it('prefers a stored Type over a leftover switch', () => {
    expect(typeOf({ type: 'spiral', zoom: true })).toBe('spiral')
  })

  it('falls back to the default for a missing or unknown Type', () => {
    expect(typeOf({})).toBe(configDefaults.logo.type.defaultValue)
    expect(typeOf({ type: 'bloom' })).toBe(configDefaults.logo.type.defaultValue)
    expect(normalizeLoadedPreset({}).logo.type.value).toBe(configDefaults.logo.type.defaultValue)
  })

  it('keeps the bloom settings and does not carry the switch into the live config', () => {
    const { logo } = normalizeLoadedPreset({ logo: { zoom: false, bloomCopies: 5, bloomCycle: true } })
    expect(logo.bloomCopies.value).toBe(5)
    expect(logo.bloomCycle.value).toBe(true)
    expect('zoom' in logo).toBe(false)
  })

  it('saves the Type and reads it back', () => {
    const config = normalizeLoadedPreset({ logo: { type: 'ring', bloomTwist: 20 } })
    const stored = toStoredConfig(config)
    expect(stored.logo?.type).toBe('ring')
    expect(stored.logo?.zoom).toBeUndefined()
    expect(normalizeLoadedPreset(stored as Record<string, unknown>).logo.bloomTwist.value).toBe(20)
  })
})

describe('people effects', () => {
  const withTrail = (trail: 'smear' | 'echoes' | 'color', length: number) => {
    const config = structuredClone(configDefaults)
    config.people.trail.value = trail
    config.people.trailLength.value = length
    return config
  }

  it('saves the Trail and its Length with the Video layer and reads them back', () => {
    const stored = toStoredConfig(withTrail('color', 1.5))
    expect(stored.people).toEqual({ trail: 'color', trailLength: 1.5, trailSilhouette: false, trailMask: true, contours: false, contoursDirection: 'out', shockwave: false, glow: false, disperse: false, reach: 25, thirdEye: false, tunnel: false, lean: false })
    const { people } = readPreset(structuredClone(stored)).config
    expect(people.trail.value).toBe('color')
    expect(people.trailLength.value).toBe(1.5)
    expect(people.trailMask.value).toBe(true)
    const unmasked = structuredClone(configDefaults)
    unmasked.people.trailMask.value = false
    unmasked.people.trailSilhouette.value = true
    expect(readPreset(toStoredConfig(unmasked)).config.people).toMatchObject({ trailMask: { value: false }, trailSilhouette: { value: true } })
    expect(readPreset({ video: { clips: ['galaxy.mp4'] }, people: { trail: 'echoes', trailMask: 'no' } }).config.people.trailMask.value).toBe(true)
    // Bare values only: the names and ranges come from the defaults.
    expect(people.trailLength).toEqual({ ...configDefaults.people.trailLength, value: 1.5 })
  })

  it('does not store them with Video out of the stack, and such a preset loads with every effect off', () => {
    const config = withTrail('smear', 2)
    config.layers.order = config.layers.order.filter((id) => id !== 'video')
    const stored = toStoredConfig(config)
    expect(stored.people).toBeUndefined()
    expect(readPreset(structuredClone(stored)).config.people).toEqual(configDefaults.people)
  })

  it('loads a preset saved before the effects with everything off', () => {
    const { people, layers } = readPreset({ video: { clips: ['galaxy.mp4'] }, fractal: { tour: 10 } }).config
    expect(layers.order).toContain('video')
    expect(people).toEqual(configDefaults.people)
    expect(people.trail.value).toBe('off')
  })

  it('loads an unknown Trail, or a value of the wrong kind, as the default', () => {
    const read = (people: Record<string, unknown>) => readPreset({ video: { clips: ['galaxy.mp4'] }, people }).config.people
    expect(read({ trail: 'sparkles', trailLength: 0.5 }).trail.value).toBe('off')
    expect(read({ trail: 'sparkles', trailLength: 0.5 }).trailLength.value).toBe(0.5)
    expect(read({ trail: 3, trailLength: 'long' })).toEqual(configDefaults.people)
  })

  it('keeps a Length out of range, as loading does for every slider', () => {
    expect(readPreset({ video: { clips: ['galaxy.mp4'] }, people: { trail: 'echoes', trailLength: 9 } }).config.people.trailLength.value).toBe(9)
  })

  it('reads the older full-item shape', () => {
    const { people } = readPreset({ video: { clips: ['galaxy.mp4'] }, people: { trail: { value: 'smear' }, trailLength: { value: 0.3 } } }).config
    expect([people.trail.value, people.trailLength.value]).toEqual(['smear', 0.3])
  })

  const outlineValues = ({ contours, contoursDirection, shockwave, glow, reach }: typeof configDefaults.people) =>
    ({ contours: contours.value, contoursDirection: contoursDirection.value, shockwave: shockwave.value, glow: glow.value, reach: reach.value })
  const OUTLINES_OFF = { contours: false, contoursDirection: 'out', shockwave: false, glow: false, reach: 25 }

  it('saves the outline effects, the Out / In switch and the Reach with the Video layer and reads them back', () => {
    const config = structuredClone(configDefaults)
    config.people.contours.value = true
    config.people.contoursDirection.value = 'in'
    config.people.glow.value = true
    config.people.reach.value = 40
    const stored = toStoredConfig(config)
    expect(stored.people).toEqual({ trail: 'off', trailLength: 1, trailSilhouette: false, trailMask: true, contours: true, contoursDirection: 'in', shockwave: false, glow: true, disperse: false, reach: 40, thirdEye: false, tunnel: false, lean: false })
    const { people } = readPreset(structuredClone(stored)).config
    expect(outlineValues(people)).toEqual({ contours: true, contoursDirection: 'in', shockwave: false, glow: true, reach: 40 })
    // Bare values only: the names, options and ranges come from the defaults.
    expect(people.reach).toEqual({ ...configDefaults.people.reach, value: 40 })
    expect(people.contoursDirection).toEqual({ ...configDefaults.people.contoursDirection, value: 'in' })
    expect(people.shockwave).toEqual(configDefaults.people.shockwave)
  })

  it('does not store the outline effects with Video out of the stack', () => {
    const config = structuredClone(configDefaults)
    config.people.shockwave.value = true
    config.layers.order = config.layers.order.filter((id) => id !== 'video')
    const stored = toStoredConfig(config)
    expect(stored.people).toBeUndefined()
    expect(outlineValues(readPreset(structuredClone(stored)).config.people)).toEqual(OUTLINES_OFF)
  })

  it('loads a preset saved with trails only, before the outline effects, with them off', () => {
    const { people } = readPreset({ video: { clips: ['galaxy.mp4'] }, people: { trail: 'echoes', trailLength: 1.2 } }).config
    expect([people.trail.value, people.trailLength.value]).toEqual(['echoes', 1.2])
    expect(outlineValues(people)).toEqual(OUTLINES_OFF)
  })

  it('loads an unknown direction, or outline values of the wrong kind, as the defaults', () => {
    const read = (people: Record<string, unknown>) => outlineValues(readPreset({ video: { clips: ['galaxy.mp4'] }, people }).config.people)
    expect(read({ contours: true, contoursDirection: 'sideways' })).toEqual({ ...OUTLINES_OFF, contours: true })
    expect(read({ contours: 'yes', shockwave: 1, glow: null, contoursDirection: 2, reach: 'far' })).toEqual(OUTLINES_OFF)
    // A field a newer version added is left out, and the rest still loads.
    expect(read({ glow: true, sparkle: true, outlineColor: '#fff' })).toEqual({ ...OUTLINES_OFF, glow: true })
  })

  it('keeps a Reach out of range, which the renderer clamps', () => {
    expect(readPreset({ video: { clips: ['galaxy.mp4'] }, people: { glow: true, reach: 200 } }).config.people.reach.value).toBe(200)
  })

  it('reads the outline effects in the older full-item shape', () => {
    const { people } = readPreset({ video: { clips: ['galaxy.mp4'] }, people: { contours: { value: true }, contoursDirection: { value: 'in' }, reach: { value: 10 } } }).config
    expect(outlineValues(people)).toEqual({ ...OUTLINES_OFF, contours: true, contoursDirection: 'in', reach: 10 })
  })
  const followValues = ({ thirdEye, tunnel, lean }: typeof configDefaults.people) => ({ thirdEye: thirdEye.value, tunnel: tunnel.value, lean: lean.value })
  const FOLLOW_OFF = { thirdEye: false, tunnel: false, lean: false }

  it.each(['thirdEye', 'tunnel', 'lean'] as const)('saves %s and reads it back, alone', (key) => {
    const config = structuredClone(configDefaults)
    config.people[key].value = true
    const stored = toStoredConfig(config)
    expect(stored.people?.[key]).toBe(true)
    const { people } = readPreset(structuredClone(stored)).config
    expect(followValues(people)).toEqual({ ...FOLLOW_OFF, [key]: true })
    // The name and description come from the defaults, not from the preset.
    expect(people[key]).toEqual({ ...configDefaults.people[key], value: true })
  })

  it('saves Tunnel and Lean together, with the other people effects as they are', () => {
    const config = structuredClone(configDefaults)
    config.people.tunnel.value = true
    config.people.lean.value = true
    config.people.glow.value = true
    const { people } = readPreset(structuredClone(toStoredConfig(config))).config
    expect(followValues(people)).toEqual({ thirdEye: false, tunnel: true, lean: true })
    expect(outlineValues(people)).toEqual({ ...OUTLINES_OFF, glow: true })
  })

  it('does not store Tunnel and Lean with Video out of the stack', () => {
    const config = structuredClone(configDefaults)
    config.people.tunnel.value = true
    config.people.lean.value = true
    config.layers.order = config.layers.order.filter((id) => id !== 'video')
    const stored = toStoredConfig(config)
    expect(stored.people).toBeUndefined()
    expect(followValues(readPreset(structuredClone(stored)).config.people)).toEqual(FOLLOW_OFF)
  })

  it('loads an old preset, saved before Tunnel and Lean or before any people effect, with both off', () => {
    const outlinesOnly = readPreset({ video: { clips: ['galaxy.mp4'] }, people: { trail: 'echoes', trailLength: 1.2, contours: true, reach: 30 } }).config.people
    expect(followValues(outlinesOnly)).toEqual(FOLLOW_OFF)
    expect(outlinesOnly.contours.value).toBe(true)
    expect(followValues(readPreset({ video: { clips: ['galaxy.mp4'] }, fractal: { tour: 10 } }).config.people)).toEqual(FOLLOW_OFF)
  })

  it('loads a Tunnel or Lean value of the wrong kind as off, and leaves out a field it does not know', () => {
    const read = (people: Record<string, unknown>) => followValues(readPreset({ video: { clips: ['galaxy.mp4'] }, people }).config.people)
    expect(read({ tunnel: 'behind', lean: 0.4 })).toEqual(FOLLOW_OFF)
    expect(read({ tunnel: 1, lean: null })).toEqual(FOLLOW_OFF)
    expect(read({ tunnel: true, lean: 'left' })).toEqual({ ...FOLLOW_OFF, tunnel: true })
    // A field a newer version added is left out, and the rest still loads.
    expect(read({ lean: true, skeleton: true, sway: 3 })).toEqual({ ...FOLLOW_OFF, lean: true })
  })

  it('loads a Third eye value of the wrong kind as off', () => {
    const read = (people: Record<string, unknown>) => followValues(readPreset({ video: { clips: ['galaxy.mp4'] }, people }).config.people)
    expect(read({ thirdEye: 'forehead' })).toEqual(FOLLOW_OFF)
    expect(read({ thirdEye: 1 })).toEqual(FOLLOW_OFF)
    expect(read({ thirdEye: null, tunnel: true })).toEqual({ ...FOLLOW_OFF, tunnel: true })
    expect(read({ thirdEye: { x: 0.4, y: 0.2 } })).toEqual(FOLLOW_OFF)
  })

  it('loads a preset saved with Tunnel and Lean, before the Third eye, with it off and the logo where it was stored', () => {
    const { people, logo } = readPreset({ video: { clips: ['galaxy.mp4'] }, people: { tunnel: true, lean: true }, logo: { positionX: 0.2, positionY: 0.7, size: 1.5 } }).config
    expect(followValues(people)).toEqual({ thirdEye: false, tunnel: true, lean: true })
    expect([logo.positionX.value, logo.positionY.value, logo.size.value]).toEqual([0.2, 0.7, 1.5])
  })

  it('saves the logo as it is stored with the Third eye on: following is drawn, never written, so the switch is all a preset gets', () => {
    const config = structuredClone(configDefaults)
    config.logo.positionX.value = 0.2
    config.logo.positionY.value = 0.7
    config.logo.size.value = 1.5
    const before = toStoredConfig(structuredClone(config)).logo
    config.people.thirdEye.value = true
    const stored = toStoredConfig(config)
    expect(stored.logo).toEqual(before)
    expect(stored.logo).toMatchObject({ positionX: 0.2, positionY: 0.7, size: 1.5 })
    expect(stored.people?.thirdEye).toBe(true)
    const loaded = readPreset(structuredClone(stored)).config
    expect(loaded.people.thirdEye.value).toBe(true)
    expect([loaded.logo.positionX.value, loaded.logo.positionY.value, loaded.logo.size.value]).toEqual([0.2, 0.7, 1.5])
  })

  it('reads Tunnel and Lean in the older full-item shape', () => {
    const { people } = readPreset({ video: { clips: ['galaxy.mp4'] }, people: { thirdEye: { value: true }, tunnel: { value: true }, lean: { value: true } } }).config
    expect(followValues(people)).toEqual({ thirdEye: true, tunnel: true, lean: true })
  })
})
