import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logoHeading, userHeading } from './heading'
import { applyPresetStart } from './presetStart'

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
