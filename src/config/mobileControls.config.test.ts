import { describe, expect, it } from 'vitest'

import { CONTROLS_MODE_DEFAULT, CONTROLS_MODE_OPTIONS, CONTROLS_MODES, controlsVisibility, isControlsMode } from './mobileControls.config'

describe('controls mode', () => {
  it('defaults to Full', () => {
    expect(CONTROLS_MODE_DEFAULT).toBe('full')
  })

  it.each(['full', 'limited', 'none'])('accepts %s', (mode) => {
    expect(isControlsMode(mode)).toBe(true)
  })

  it.each(['Full', '', 'minimal', 3, null, undefined])('rejects %s', (mode) => {
    expect(isControlsMode(mode)).toBe(false)
  })

  it('has one picker row per mode, in order', () => {
    expect(CONTROLS_MODE_OPTIONS.map((o) => o.mode)).toEqual([...CONTROLS_MODES])
    expect(CONTROLS_MODE_OPTIONS.map((o) => o.title)).toEqual(['Full', 'Limited', 'None'])
  })
})

describe('controlsVisibility', () => {
  it('shows the bar and badge at rest in Full, fading when idle, with the full readout', () => {
    expect(controlsVisibility('full', false)).toEqual({ bar: true, badge: true, fadeWhenIdle: true, restsShown: true, readout: 'full' })
  })

  it('hides the bar and keeps the badge, unfaded, in Full while a sheet is open', () => {
    expect(controlsVisibility('full', true)).toEqual({ bar: false, badge: true, fadeWhenIdle: false, restsShown: true, readout: 'full' })
  })

  it.each([['limited', 'compact'], ['none', 'none']] as const)('has the bar and badge in %s, resting faded', (mode, readout) => {
    expect(controlsVisibility(mode, false)).toEqual({ bar: true, badge: true, fadeWhenIdle: true, restsShown: false, readout })
  })

  it.each(['limited', 'none'] as const)('keeps the badge and drops the bar while the menu is open in %s', (mode) => {
    const visibility = controlsVisibility(mode, true)
    expect(visibility.badge).toBe(true)
    expect(visibility.bar).toBe(false)
    expect(visibility.fadeWhenIdle).toBe(false)
  })
})
