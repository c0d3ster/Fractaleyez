import { describe, expect, it } from 'vitest'

import { LAYER_REGIONS, LayerRegion } from '../../config/configDefaults'
import { compositeFragmentShader, compositeSpillFragmentShader, MAX_COMPOSITE_LAYERS, REGION_WEIGHTS, regionWeights } from './composite.glsl'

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

  // The shader's own lines for one slot, run here off a person: what the layer adds, and how much it covers.
  const spillAt = (region: LayerRegion, trail: { color: number; alpha: number }, background: number, isCutOut = true): { shown: number; weight: number } => {
    const [base, perPerson] = REGION_WEIGHTS[region]
    const texel = trail.color * trail.alpha + background * (1 - trail.alpha)
    const spillColor = trail.color * trail.alpha
    const spillShown = isCutOut ? base + perPerson : 1
    const weight = base + (spillShown - base) * trail.alpha
    const color = (spillColor * spillShown + Math.max(texel - spillColor, 0) * base) / Math.max(weight, 0.0001)
    return { shown: color * weight, weight }
  }

  it('has the lines the cases below run', () => {
    expect(compositeSpillFragmentShader).toContain('float spillShown = (uSpillSlot == 0 ? uSpillCutOut : uSpillMasks) ? uRegion[0].x + uRegion[0].y : (uSpillSlot == 0 ? 1.0 : weight);')
    expect(compositeSpillFragmentShader).toContain('float spillWeight = mix(weight, spillShown, spill);')
    expect(compositeSpillFragmentShader).toContain('color = (spillColor * spillShown + max(texel.rgb - spillColor, 0.0) * weight) * uOpacity[0] / max(spillWeight, 0.0001); }')
  })

  it('counts the trail as the people for every layer\'s region, not only the one that draws it', () => {
    const applied = compositeSpillFragmentShader.match(/^\s*weight = spillWeight;/gm) ?? []
    expect(applied).toHaveLength(MAX_COMPOSITE_LAYERS)
  })

  it('shows a trail over the picture on Everywhere, as the layer drew it', () => {
    const { shown, weight } = spillAt('everywhere', { color: 0.8, alpha: 0.5 }, 0.4)
    expect(shown).toBeCloseTo(0.6, 9)
    expect(weight).toBe(1)
  })

  it('shows only the trail on People, with none of the background that is clipped there', () => {
    const { shown, weight } = spillAt('people', { color: 0.8, alpha: 0.5 }, 0.4)
    expect(shown).toBeCloseTo(0.4, 9)
    expect(weight).toBeCloseTo(0.5, 9)
    expect(spillAt('people', { color: 0, alpha: 0 }, 0.4)).toEqual({ shown: 0, weight: 0 })
  })

  it('cuts a trail out on Background, where the people are cut out: a silhouette, with nothing of the person in it', () => {
    expect(spillAt('background', { color: 0.8, alpha: 1 }, 0.4)).toEqual({ shown: 0, weight: 0 })
    const { shown, weight } = spillAt('background', { color: 0.8, alpha: 0.25 }, 0.4)
    expect(shown).toBeCloseTo(0.3, 9)
    expect(weight).toBeCloseTo(0.75, 9)
  })

  it('shows the picture of the person on Background too when it is not a silhouette, and the same as ever on the other regions', () => {
    const trail = { color: 0.8, alpha: 0.5 }
    expect(spillAt('background', trail, 0.4, false).shown).toBeCloseTo(0.6, 9)
    expect(spillAt('background', trail, 0.4, false).weight).toBe(1)
    expect(spillAt('people', trail, 0.4, false)).toEqual(spillAt('people', trail, 0.4))
    expect(spillAt('everywhere', trail, 0.4, false)).toEqual(spillAt('everywhere', trail, 0.4))
  })

  it('differ only by the spill', () => {
    const withoutSpill = compositeSpillFragmentShader.split('\n').filter((line) => !/[sS]pill/.test(line)).join('\n')
    expect(withoutSpill.replace(/\s+/g, ' ')).toBe(compositeFragmentShader.replace(/\s+/g, ' '))
  })
})
