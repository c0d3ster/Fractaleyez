import { describe, expect, it } from 'vitest'

import { computeSides, computeSidesOffThread, isSidesRequest, isSidesResult } from './logo-sides'

// A 4x4 image: a solid 2x2 square in the middle, red on the left column and blue on the right, the rest see-through.
const square = (): Uint8ClampedArray => {
  const data = new Uint8ClampedArray(4 * 4 * 4)
  ;[[1, 1, 255, 0, 0], [1, 2, 255, 0, 0], [2, 1, 0, 0, 255], [2, 2, 0, 0, 255]].forEach(([x = 0, y = 0, r = 0, g = 0, b = 0]) => {
    data.set([r, g, b, 200], (y * 4 + x) * 4)
  })
  return data
}

describe('computeSides', () => {
  it('makes the solid part of the caps fully opaque and leaves the rest', () => {
    const { filled } = computeSides(square(), 4, 4, 128)
    expect(filled[(1 * 4 + 1) * 4 + 3]).toBe(255)
    expect(filled[3]).toBe(0)
  })

  it('gives the same sides off the main thread (here without a worker) and leaves the caller its pixels', async () => {
    const data = square()
    const before = data.slice()
    const sides = await computeSidesOffThread(data, 4, 4, 128)
    expect(sides).toEqual(computeSides(square(), 4, 4, 128))
    expect(data).toEqual(before)
  })
})

describe('worker message guards', () => {
  it('accept the shapes the two sides send and reject others', () => {
    const sides = computeSides(square(), 4, 4, 128)
    expect(isSidesResult({ id: 1, ...sides })).toBe(true)
    expect(isSidesResult({ id: 1, filled: sides.filled })).toBe(false)
    expect(isSidesRequest({ id: 1, data: square(), width: 4, height: 4, cutoff: 128 })).toBe(true)
    expect(isSidesRequest({ id: 1, data: [], width: 4, height: 4, cutoff: 128 })).toBe(false)
  })
})
