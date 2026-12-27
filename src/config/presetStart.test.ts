import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logoHeading, userHeading } from './heading'
import { configDefaults } from './configDefaults'
import { applyPresetStart, currentStart } from './presetStart'

const camera = { x: 0, y: 0 }

beforeEach(() => {
  vi.stubGlobal('window', {})
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('applyPresetStart', () => {
  it('points Rotation and the logo at the preset’s bearings, whatever the last preset left them at', () => {
    userHeading.report(2)
    logoHeading.report(2)
    const { placements } = logoHeading
    applyPresetStart({ camera, bearing: 0.5, logoBearing: 0 })
    expect(userHeading.angle).toBe(0.5)
    expect(logoHeading.angle).toBe(0)
    expect(logoHeading.placements).toBe(placements + 1)
  })

  it('leaves the logo as it is for a preset without one, since it may still be fading out', () => {
    logoHeading.report(2)
    const { revision } = logoHeading
    applyPresetStart({ camera, bearing: 0, logoBearing: null })
    expect(logoHeading.angle).toBe(2)
    expect(logoHeading.revision).toBe(revision)
  })
})

describe('currentStart', () => {
  const withOrder = (order: typeof configDefaults.layers.order): typeof configDefaults => ({ ...configDefaults, layers: { ...configDefaults.layers, order } })

  it('puts the view back after another preset has moved it', () => {
    let position = { x: 12, y: -8 }
    window.getVirtualCameraPosition = () => position
    window.setVirtualCameraPosition = (x, y) => { position = { x, y } }
    userHeading.set(0.3)
    logoHeading.place(0.7)
    const before = currentStart(withOrder(['logo']))
    applyPresetStart({ camera, bearing: 2, logoBearing: 1.9 })
    applyPresetStart(before)
    expect(position).toEqual({ x: 12, y: -8 })
    expect(userHeading.angle).toBeCloseTo(0.3)
    expect(logoHeading.angle).toBeCloseTo(0.7)
  })

  it('has no logo bearing for a look without a logo', () => {
    expect(currentStart(withOrder(['orbit'])).logoBearing).toBeNull()
  })
})
