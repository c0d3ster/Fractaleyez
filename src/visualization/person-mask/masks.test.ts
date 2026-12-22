import { describe, expect, it } from 'vitest'

import { markedShare, maskFromGrids } from './masks'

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
