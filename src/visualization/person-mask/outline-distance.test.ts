import { describe, expect, it } from 'vitest'

import type { Mask } from './masks'
import { NO_OUTLINE, outlineDistance } from './outline-distance'

// The model's mask size.
const SIZE = 78

/** A soft mask of a shape given as its own signed distance in screen heights (negative inside), as the model gives one: 128 on the outline, sloping over `soft`. */
const maskOf = (shape: (x: number, y: number) => number, aspect: number, soft = 0.03, width = SIZE, height = SIZE): Mask => {
  const data = new Uint8Array(width * height)
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const distance = shape(((column + 0.5) / width) * aspect, (row + 0.5) / height)
      data[row * width + column] = Math.max(0, Math.min(255, Math.round(128 - (distance / soft) * 127)))
    }
  }
  return { data, width, height }
}

/** The largest difference from the shape's own distance over every cell within `within` of the outline. */
const worstError = (shape: (x: number, y: number) => number, aspect: number, within: number, mask = maskOf(shape, aspect)): { outside: number; inside: number; cells: number } => {
  const field = outlineDistance(mask, aspect)
  const worst = { outside: 0, inside: 0, cells: 0 }
  for (let row = 0; row < mask.height; row++) {
    for (let column = 0; column < mask.width; column++) {
      const expected = shape(((column + 0.5) / mask.width) * aspect, (row + 0.5) / mask.height)
      if (Math.abs(expected) > within) continue
      const error = Math.abs((field[row * mask.width + column] ?? 0) - expected)
      const side = expected >= 0 ? 'outside' : 'inside'
      worst[side] = Math.max(worst[side], error)
      worst.cells++
    }
  }
  return worst
}

const circle = (centerX: number, centerY: number, radius: number) => (x: number, y: number): number => Math.hypot(x - centerX, y - centerY) - radius

describe('outlineDistance', () => {
  it('matches a circle on a square screen, outside and inside', () => {
    // A cell is 1/78 of the screen, about 0.013.
    const { outside, inside, cells } = worstError(circle(0.5, 0.5, 0.25), 1, 0.2)
    expect(cells).toBeGreaterThan(3000)
    expect(outside).toBeLessThan(0.008)
    expect(inside).toBeLessThan(0.008)
  })

  it('matches a circle on a wide screen, where a cell is wider than it is tall', () => {
    const aspect = 16 / 9
    // Round on screen, so an oval in the mask: 0.25 screen heights is 11 cells across and 19.5 down.
    const { outside, inside, cells } = worstError(circle(aspect / 2, 0.5, 0.25), aspect, 0.2)
    expect(cells).toBeGreaterThan(2000)
    expect(outside).toBeLessThan(0.012)
    expect(inside).toBeLessThan(0.012)
  })

  it('matches a circle on a tall screen', () => {
    const aspect = 9 / 16
    const { outside, inside } = worstError(circle(aspect / 2, 0.5, 0.15), aspect, 0.12)
    expect(outside).toBeLessThan(0.008)
    expect(inside).toBeLessThan(0.008)
  })

  it('matches a straight edge that is not on the grid', () => {
    const aspect = 16 / 9
    // Everything left of x = 0.7 screen heights is a person.
    const edge = (x: number): number => x - 0.7
    const { outside, inside } = worstError(edge, aspect, 0.5)
    expect(outside).toBeLessThan(0.002)
    expect(inside).toBeLessThan(0.002)
  })

  it('finds the outline of a mask with a hard edge, with no soft values to go by', () => {
    const { outside, inside } = worstError(circle(0.5, 0.5, 0.25), 1, 0.2, maskOf(circle(0.5, 0.5, 0.25), 1, 0.0001))
    expect(outside).toBeLessThan(0.012)
    expect(inside).toBeLessThan(0.012)
  })

  it('is negative on a person and positive off them', () => {
    const mask = maskOf(circle(0.5, 0.5, 0.25), 1)
    const field = outlineDistance(mask, 1)
    const at = (x: number, y: number): number => field[Math.floor(y * SIZE) * SIZE + Math.floor(x * SIZE)] ?? 0
    expect(at(0.5, 0.5)).toBeLessThan(-0.2)
    expect(at(0.05, 0.05)).toBeGreaterThan(0.3)
  })

  it('measures the nearer of two people', () => {
    const two = (x: number, y: number): number => Math.min(circle(0.3, 0.5, 0.1)(x, y), circle(1.4, 0.5, 0.1)(x, y))
    const { outside, inside } = worstError(two, 16 / 9, 0.3)
    expect(outside).toBeLessThan(0.012)
    expect(inside).toBeLessThan(0.012)
  })

  it('does not take the edge of the picture for an outline', () => {
    // A body that runs off the bottom: the only outline is its top.
    const body = (_x: number, y: number): number => 0.6 - y
    const { outside, inside } = worstError(body, 1, 0.5)
    // The smoothing has no cell beyond the last row to go by, which costs a quarter of a cell there.
    expect(outside).toBeLessThan(0.004)
    expect(inside).toBeLessThan(0.004)
  })

  it('is far from everything with nobody there, and deep inside with a person all over it', () => {
    const empty: Mask = { data: new Uint8Array(SIZE * SIZE), width: SIZE, height: SIZE }
    expect([...new Set(outlineDistance(empty, 1))]).toEqual([NO_OUTLINE])
    const full: Mask = { data: new Uint8Array(SIZE * SIZE).fill(255), width: SIZE, height: SIZE }
    expect([...new Set(outlineDistance(full, 1))]).toEqual([-NO_OUTLINE])
  })

  it('fills the array it is given, and makes one when the size is wrong', () => {
    const mask = maskOf(circle(0.5, 0.5, 0.25), 1)
    const kept = new Float32Array(SIZE * SIZE)
    expect(outlineDistance(mask, 1, kept)).toBe(kept)
    expect(outlineDistance(mask, 1, new Float32Array(4))).toHaveLength(SIZE * SIZE)
  })

  it('takes well under a millisecond a mask', () => {
    const mask = maskOf(circle(0.5, 0.5, 0.25), 1)
    outlineDistance(mask, 1)
    const started = performance.now()
    for (let i = 0; i < 20; i++) outlineDistance(mask, 1)
    // Generous, for a busy test machine: it is about 0.3 ms.
    expect((performance.now() - started) / 20).toBeLessThan(5)
  })
})
