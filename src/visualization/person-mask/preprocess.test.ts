import { describe, expect, it } from 'vitest'

import { preprocess } from './preprocess'

// browser-vision-bench's tests, plus the case the worker always has.
describe('preprocess', () => {
  it('normalizes a flat image to one value per channel', () => {
    const data = new Uint8ClampedArray(4 * 4 * 4).fill(255)
    const out = preprocess({ data, width: 4, height: 4 }, 2)
    expect(out).toHaveLength(12)
    expect(out[0]).toBeCloseTo((1 - 0.485) / 0.229, 5)
    expect(out[11]).toBeCloseTo((1 - 0.406) / 0.225, 5)
  })

  it('samples at half-pixel centers without antialiasing', () => {
    const data = new Uint8ClampedArray([0, 0, 0, 255, 100, 100, 100, 255, 200, 200, 200, 255, 250, 250, 250, 255])
    const red = (preprocess({ data, width: 4, height: 1 }, 2)[0] ?? 0) * 0.229 + 0.485
    expect(red * 255).toBeCloseTo(50, 3)
  })

  it('keeps the pixels of a picture that is already the right size, one plane per channel', () => {
    const data = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 100, 110, 120, 255])
    const out = preprocess({ data, width: 2, height: 2 }, 2)
    const plane = (channel: number, mean: number, std: number): number[] =>
      [...out.subarray(channel * 4, channel * 4 + 4)].map((value) => Math.round((value * std + mean) * 255))
    expect([plane(0, 0.485, 0.229), plane(1, 0.456, 0.224), plane(2, 0.406, 0.225)]).toEqual([[10, 40, 70, 100], [20, 50, 80, 110], [30, 60, 90, 120]])
  })
})
