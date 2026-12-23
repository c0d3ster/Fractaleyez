import { describe, expect, it } from 'vitest'

import type { LayerId, LayerRegion } from '../../config/configDefaults'
import { RegionFade } from './region-fade'

const LAYER: LayerId = 'fractal'
const FADE_MS = 1000

const run = (fade: RegionFade, region: LayerRegion, ms: number, hasMask = true, isLeaving = false): readonly [number, number] =>
  fade.step(LAYER, { region, hasMask, isLeaving }, ms, FADE_MS)

describe('RegionFade', () => {
  it('draws a layer in its region from its first frame', () => {
    expect(run(new RegionFade(), 'people', 16)).toEqual([0, 1])
  })

  it('crossfades from Everywhere once the mask is there', () => {
    const fade = new RegionFade()
    expect(run(fade, 'people', 16, false)).toEqual([1, 0])
    expect(run(fade, 'people', 500)).toEqual([0.5, 0.5])
    expect(run(fade, 'people', 500)).toEqual([0, 1])
  })

  it('keeps needing the mask until it has faded back to Everywhere', () => {
    const fade = new RegionFade()
    run(fade, 'people', 16)
    run(fade, 'everywhere', 500)
    expect(fade.isShaped(LAYER)).toBe(true)
    expect(run(fade, 'everywhere', 500)).toEqual([1, 0])
    expect(fade.isShaped(LAYER)).toBe(false)
  })

  it('goes straight from people to the background, half of each on the way', () => {
    const fade = new RegionFade()
    run(fade, 'people', 16)
    const [base, perPerson] = run(fade, 'background', 500)
    expect([base, base + perPerson]).toEqual([0.5, 0.5])
    expect(run(fade, 'background', 500)).toEqual([1, -1])
  })

  it('carries on from where it is when the region changes halfway', () => {
    const fade = new RegionFade()
    run(fade, 'everywhere', 16)
    run(fade, 'people', 500)
    expect(run(fade, 'everywhere', 0)).toEqual([0.5, 0.5])
  })

  it('keeps the shape of a layer that is fading out', () => {
    const fade = new RegionFade()
    run(fade, 'people', 16)
    expect(run(fade, 'everywhere', 500, true, true)).toEqual([0, 1])
  })

  it('switches at once with a Crossfade Duration of 0', () => {
    const fade = new RegionFade()
    run(fade, 'everywhere', 16)
    expect(fade.step(LAYER, { region: 'people', hasMask: true }, 16, 0)).toEqual([0, 1])
  })

  it('starts over for a layer that was gone', () => {
    const fade = new RegionFade()
    run(fade, 'everywhere', 16)
    fade.keepOnly([])
    expect(run(fade, 'people', 16)).toEqual([0, 1])
  })
})
