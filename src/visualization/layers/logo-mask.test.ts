import { describe, expect, it } from 'vitest'

import { maskFromPixels } from './logo-mask'

/** Pixels as they are read back: bottom row first, four bytes each, the alpha last. */
const pixelsOf = (rowsTopFirst: number[][]): Uint8Array =>
  new Uint8Array([...rowsTopFirst].reverse().flatMap((row) => row.flatMap((alpha) => [0, 0, 0, alpha])))

describe('maskFromPixels', () => {
  it('takes the alpha of each pixel, with the top row first', () => {
    const { cells } = maskFromPixels(pixelsOf([[255, 0], [0, 40], [0, 0]]), 2, 3)
    expect(cells.width).toBe(2)
    expect(cells.height).toBe(3)
    expect([...cells.data]).toEqual([255, 0, 0, 40, 0, 0])
  })

  it('measures how tall the logo is as a share of the height, counting only what is mostly covered', () => {
    expect(maskFromPixels(pixelsOf([[0, 0], [200, 0], [0, 255], [0, 90]]), 2, 4).extent).toBe(0.5)
    expect(maskFromPixels(pixelsOf([[255, 255]]), 2, 1).extent).toBe(1)
  })

  it('has no extent with nothing drawn', () => {
    expect(maskFromPixels(pixelsOf([[0, 0], [0, 100]]), 2, 2).extent).toBe(0)
  })
})
