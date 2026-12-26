import { describe, expect, it } from 'vitest'

import { LAYER_REGIONS, LayerRegion } from '../../config/configDefaults'
import { compositeFragmentShader, compositeSpillFragmentShader, regionWeights } from './composite.glsl'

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

describe('the composite programs', () => {
  it('leaves the spill out of the plain one, so a look without a trail draws as it always has', () => {
    expect(compositeFragmentShader).not.toContain('pill')
    expect(compositeSpillFragmentShader).toContain('uSpillSlot == 0')
  })

  it('shows off the region the spill\'s own color, not the picture it is blended into', () => {
    expect(compositeSpillFragmentShader).toContain('vec3 spillColor = spillTexel.rgb;')
    expect(compositeSpillFragmentShader).toContain('color = mix(spillColor, texel.rgb, weight) * uOpacity[0] / spillWeight;')
  })

  it('differ only by the spill', () => {
    const withoutSpill = compositeSpillFragmentShader.split('\n').filter((line) => !/[sS]pill/.test(line)).join('\n')
    expect(withoutSpill.replace(/\s+/g, ' ')).toBe(compositeFragmentShader.replace(/\s+/g, ' '))
  })
})
