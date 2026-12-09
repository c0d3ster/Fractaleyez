import { describe, expect, it } from 'vitest'

import { ROUND_EDGE } from './logo-bloom'
import { HULL_SAMPLES, convexHull, edgeFromHull, traceHull } from './logo-hull'

/** An RGBA image `width` by `height` with the pixels `opaque` says are solid. */
const image = (width: number, height: number, opaque: (x: number, y: number) => boolean): Uint8ClampedArray => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data[(y * width + x) * 4 + 3] = opaque(x, y) ? 255 : 0
  }
  return data
}

const at = (radii: Float32Array, degrees: number): number => radii[Math.round((degrees / 360) * HULL_SAMPLES) % HULL_SAMPLES]!

describe('convexHull', () => {
  it('drops the points inside', () => {
    const hull = convexHull([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }, { x: 1, y: 1 }])
    expect(hull).toHaveLength(4)
    expect(hull).not.toContainEqual({ x: 1, y: 1 })
  })
})

describe('traceHull', () => {
  it('measures a filled square from its middle, in logo heights', () => {
    const radii = traceHull(image(40, 40, () => true), 40, 40, 128)!
    expect(at(radii, 0)).toBeCloseTo(0.5)
    expect(at(radii, 90)).toBeCloseTo(0.5)
    expect(at(radii, 45)).toBeCloseTo(Math.SQRT1_2, 2)
  })

  it('measures a wide image in its own heights', () => {
    const radii = traceHull(image(80, 40, () => true), 80, 40, 128)!
    expect(at(radii, 0)).toBeCloseTo(0.5)
    expect(at(radii, 90)).toBeCloseTo(1)
  })

  it('bridges the gaps of a wordmark, so letters read as one outline', () => {
    // Three "letters" with empty columns between them across the middle third of the height.
    const word = image(90, 30, (x, y) => y >= 10 && y < 20 && Math.floor(x / 10) % 2 === 0)
    const radii = traceHull(word, 90, 30, 128)!
    // Straight up from the middle there is a gap in the pixels, but the hull's top edge is still there.
    expect(at(radii, 0)).toBeCloseTo(5 / 30)
  })

  it('ignores pixels under the cutoff and returns null for an empty image', () => {
    expect(traceHull(image(10, 10, () => false), 10, 10, 128)).toBeNull()
  })
})

describe('edgeFromHull', () => {
  it('reads the nearest sample whichever way round the direction is given', () => {
    const radii = new Float32Array(HULL_SAMPLES).map((_, i) => i)
    const edge = edgeFromHull(radii)
    expect(edge(0)).toBe(0)
    expect(edge(2 * Math.PI)).toBe(0)
    expect(edge(-Math.PI / 2)).toBe(270)
  })

  it('falls back to a round outline with nothing traced', () => {
    expect(edgeFromHull(null)).toBe(ROUND_EDGE)
  })
})
