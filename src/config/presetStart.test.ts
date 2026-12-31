import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logoHeading, userHeading } from './heading'
import { configDefaults } from './configDefaults'
import { applyPresetStart, currentStart } from './presetStart'

const camera = { x: 0, y: 0 }
const shape = null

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
    applyPresetStart({ camera, bearing: 0.5, logoBearing: 0, shape })
    expect(userHeading.angle).toBe(0.5)
    expect(logoHeading.angle).toBe(0)
    expect(logoHeading.placements).toBe(placements + 1)
  })

  it('leaves the logo as it is for a preset without one, since it may still be fading out', () => {
    logoHeading.report(2)
    const { revision } = logoHeading
    applyPresetStart({ camera, bearing: 0, logoBearing: null, shape })
    expect(logoHeading.angle).toBe(2)
    expect(logoHeading.revision).toBe(revision)
  })
})

describe('the fractal shape', () => {
  it('goes to the point picked by hand without passing the slider\'s path, and back to the path for a preset without one', () => {
    const setJuliaShape = vi.fn()
    const clearJuliaShape = vi.fn()
    Object.assign(window, { setJuliaShape, clearJuliaShape })
    applyPresetStart({ camera, bearing: 0, logoBearing: null, shape: { re: 0.1, im: 0.2 } })
    expect(setJuliaShape).toHaveBeenCalledWith(0.1, 0.2)
    expect(clearJuliaShape).not.toHaveBeenCalled()
    applyPresetStart({ camera, bearing: 0, logoBearing: null, shape })
    expect(setJuliaShape).toHaveBeenCalledTimes(1)
    expect(clearJuliaShape).toHaveBeenCalledTimes(1)
  })

  it('is part of where the view is now', () => {
    expect(currentStart(configDefaults).shape).toBeNull()
    window.getManualShape = () => ({ re: 0.1, im: 0.2 })
    expect(currentStart(configDefaults).shape).toEqual({ re: 0.1, im: 0.2 })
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
    applyPresetStart({ camera, bearing: 2, logoBearing: 1.9, shape })
    applyPresetStart(before)
    expect(position).toEqual({ x: 12, y: -8 })
    expect(userHeading.angle).toBeCloseTo(0.3)
    expect(logoHeading.angle).toBeCloseTo(0.7)
  })

  it('has no logo bearing for a look without a logo', () => {
    expect(currentStart(withOrder(['orbit'])).logoBearing).toBeNull()
  })
})
