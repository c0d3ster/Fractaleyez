import { describe, expect, it } from 'vitest'

import { markedShare, maskFromGrids, MAX_SHAPES, shapesFromGrids } from './masks'

describe('maskFromGrids', () => {
  // browser-vision-bench's test.
  it('merges everyone into one mask, keeping the surest value', () => {
    const { data } = maskFromGrids([{ query: 0 }, { query: 1 }], new Float32Array([8, -8, -8, -8, -8, -8, -8, 8]), 2, 2)
    expect([...data]).toEqual([255, 1, 1, 255])
  })

  it('leaves out finds that were not asked for, and is empty with nobody there', () => {
    const logits = new Float32Array([8, 8, 0, -99])
    expect([...maskFromGrids([{ query: 1 }], logits, 2, 1).data]).toEqual([128, 0])
    expect([...maskFromGrids([], logits, 2, 1).data]).toEqual([0, 0])
  })
})

describe('markedShare', () => {
  it('counts from the edge value up', () => {
    expect(markedShare(new Uint8Array([0, 127, 128, 255]))).toBe(0.5)
  })
})

describe('shapesFromGrids', () => {
  const logits = new Float32Array([8, -8, -8, -8, -8, -8, -8, 8])

  it('keeps each person in a grid of their own, which the one mask merges away, with the same values', () => {
    const people = [{ query: 0, box: [0, 0, 100, 50] as [number, number, number, number] }, { query: 1, box: [100, 50, 200, 100] as [number, number, number, number] }]
    const shapes = shapesFromGrids(people, logits, 2, 2, 200, 100)
    expect(shapes.map(({ cells }) => [...cells.data])).toEqual([[255, 1, 1, 1], [1, 1, 1, 255]])
    expect(shapes.map(({ cells }) => [cells.width, cells.height])).toEqual([[2, 2], [2, 2]])
    expect([...maskFromGrids(people, logits, 2, 2).data]).toEqual([255, 1, 1, 255])
  })

  it('gives each box as shares of the frame, so it lies as the mask does', () => {
    const [shape] = shapesFromGrids([{ query: 1, box: [50, 25, 200, 100] }], logits, 2, 2, 200, 100)
    expect(shape?.box).toEqual([0.25, 0.25, 1, 1])
  })

  it('puts the largest first, and leaves out the smallest past the most it keeps apart', () => {
    const many = Array.from({ length: MAX_SHAPES + 2 }, (_, index) => ({ query: index % 2, box: [0, 0, 10 * (index + 1), 10] as [number, number, number, number] }))
    const shapes = shapesFromGrids(many, logits, 2, 2, 100, 10)
    expect(shapes).toHaveLength(MAX_SHAPES)
    expect(shapes.map(({ box }) => box[2])).toEqual([0.6, 0.5, 0.4, 0.3])
  })

  it('is empty with nobody there', () => {
    expect(shapesFromGrids([], logits, 2, 2, 100, 100)).toEqual([])
  })
})
