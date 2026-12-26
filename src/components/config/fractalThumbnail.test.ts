import { describe, expect, it } from 'vitest'

import { buildColorState } from '../../config/colorState'
import { configDefaults } from '../../config/configDefaults'
import { sampleLut } from '../../config/paletteLut'
import { FRACTAL_FAMILIES } from '../../visualization/fractal-families'
import { PALETTE_PER_COUNT } from './escapeMapColors'
import { coloredShare, squareWithColor, thumbnailCounts, vividHue } from './fractalThumbnail'

const colorWith = (palette: string): ReturnType<typeof buildColorState> =>
  buildColorState({ ...configDefaults.color, palette: { ...configDefaults.color.palette, value: [palette] } })

describe('squareWithColor', () => {
  it('has color and shape in it for every Type, all along its tour', () => {
    FRACTAL_FAMILIES.forEach((family) => {
      family.tour.forEach(([re, im]) => {
        const counts = squareWithColor(family, 28, { re, im }, 0.22)
        expect(counts).toHaveLength(28 * 28)
        expect(coloredShare(counts), `${family.label} at ${re}, ${im}`).toBeGreaterThanOrEqual(0.2)
      })
    })
  })

  it('stays in the middle when that has enough color', () => {
    const [classic] = FRACTAL_FAMILIES
    if (!classic) throw new Error('no families')
    const shape = { re: -0.8, im: 0.156 }
    expect(squareWithColor(classic, 28, shape, 0.22)).toEqual(thumbnailCounts(classic, 28, 28, shape))
  })
})

describe('vividHue', () => {
  it('paints the most common count in a strong color, though the palette starts nearly black', () => {
    const color = colorWith('ember')
    const counts = new Float32Array([4, 4, 4, 9, -1, -1, -1, -1])
    const channels = sampleLut(color.lut, 4 * PALETTE_PER_COUNT * color.cycles + color.phase + vividHue(counts, color))
    expect(Math.max(...channels)).toBeGreaterThan(0.8)
    expect(Math.max(...channels) - Math.min(...channels)).toBeGreaterThan(0.7)
  })

  it('takes the brightest gray of a palette without color', () => {
    const color = colorWith('mono')
    const counts = new Float32Array([2, 2, 5])
    expect(Math.max(...sampleLut(color.lut, 2 * PALETTE_PER_COUNT * color.cycles + color.phase + vividHue(counts, color)))).toBeGreaterThan(0.9)
  })
})
