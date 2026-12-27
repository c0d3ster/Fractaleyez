import { describe, expect, it } from 'vitest'

import { AppConfig, configDefaults } from '../../config/configDefaults'
import { layerSections } from '../../config/layerSections'
import { LeavingConfig } from './leaving-config'

const withFractal = (isOn: boolean, tour: number): AppConfig => {
  const config = structuredClone(configDefaults)
  config.layers.meta.fractal.enabled.value = isOn
  config.fractal.tour.value = tour
  return config
}

describe('LeavingConfig', () => {
  it('keeps a layer on its own settings while it fades out, then follows the live config', () => {
    let live = withFractal(true, 42)
    let isShowing = true
    const leaving = new LeavingConfig(() => isShowing, () => live)
    const sections = layerSections('fractal', () => leaving.configFor('fractal'))
    leaving.record(['fractal'])

    live = withFractal(false, 7)
    // Before the next frame too, and on every frame of the fade.
    expect(sections.fractal.tour.value).toBe(42)
    leaving.record(['fractal'])
    expect(sections.fractal.tour.value).toBe(42)

    isShowing = false
    expect(sections.fractal.tour.value).toBe(7)
  })

  it('takes the live settings of a layer that is on at once, one brought back mid-fade included', () => {
    let live = withFractal(true, 42)
    const leaving = new LeavingConfig(() => true, () => live)
    leaving.record(['fractal'])
    live = withFractal(false, 7)
    live = withFractal(true, 13)
    expect(leaving.configFor('fractal').fractal.tour.value).toBe(13)
  })
})
