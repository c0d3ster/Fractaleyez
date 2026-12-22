import { describe, expect, it } from 'vitest'

import { LAYER_REGIONS, LayerRegion } from '../../config/configDefaults'
import { regionWeights } from './composite.glsl'

/** A layer's weight at a pixel, as the shader works it out from its `uRegion`. */
const weightAt = (region: LayerRegion, person: number, hasMask = true): number => {
  const [base, perPerson] = regionWeights(region, hasMask)
  return base + perPerson * person
}

describe('regionWeights', () => {
  it('shows a People layer on people, a Background layer off them, and an Everywhere layer in full on both', () => {
    expect([weightAt('people', 1), weightAt('people', 0)]).toEqual([1, 0])
    expect([weightAt('background', 1), weightAt('background', 0)]).toEqual([0, 1])
    expect([weightAt('everywhere', 1), weightAt('everywhere', 0)]).toEqual([1, 1])
  })

  it('splits a soft edge between the two so they add up to one', () => {
    expect(weightAt('people', 0.25) + weightAt('background', 0.25)).toBe(1)
  })

  it('draws every region as Everywhere with no mask', () => {
    LAYER_REGIONS.forEach((region) => expect(regionWeights(region, false)).toEqual(regionWeights('everywhere', true)))
  })
})
