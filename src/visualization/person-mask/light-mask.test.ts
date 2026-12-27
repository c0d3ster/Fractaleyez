import { describe, expect, it } from 'vitest'

import { LIGHT_INPUT_SIZE, LIGHT_MASK_SIZE, peopleFromLikelihood, toLightInput } from './light-mask'

const SIZE = LIGHT_INPUT_SIZE

/** Likelihoods with a filled box for each of these: left, top, right and bottom as shares of the picture. */
const drawn = (...boxes: readonly (readonly [number, number, number, number])[]): Float32Array => {
  const data = new Float32Array(SIZE * SIZE)
  boxes.forEach(([left, top, right, bottom]) => {
    for (let row = top * SIZE; row < bottom * SIZE; row++) data.fill(1, row * SIZE + left * SIZE, row * SIZE + right * SIZE)
  })
  return data
}

const cellAt = (data: Uint8Array, size: number, x: number, y: number): number | undefined => data[Math.floor(y * size) * size + Math.floor(x * size)]

describe('peopleFromLikelihood', () => {
  it('gives one person their box and their own grid', () => {
    const { mask, people } = peopleFromLikelihood(drawn([0.25, 0.5, 0.75, 1]))
    expect(mask.width).toBe(LIGHT_MASK_SIZE)
    expect(cellAt(mask.data, mask.width, 0.5, 0.75)).toBe(255)
    expect(cellAt(mask.data, mask.width, 0.5, 0.25)).toBe(0)
    expect(people.map(({ box }) => box)).toEqual([[0.25, 0.5, 0.75, 1]])
    const cells = people[0]?.cells
    expect(cells && cellAt(cells.data, cells.width, 0.5, 0.75)).toBe(255)
  })

  it('takes two people apart, the largest first', () => {
    const { people } = peopleFromLikelihood(drawn([0, 0.5, 0.25, 1], [0.5, 0.25, 1, 1]))
    expect(people.map(({ box }) => box)).toEqual([[0.5, 0.25, 1, 1], [0, 0.5, 0.25, 1]])
    const second = people[1]?.cells
    expect(second && cellAt(second.data, second.width, 0.75, 0.75)).toBe(0)
  })

  it('leaves out a patch too small to be someone', () => {
    const { mask, people } = peopleFromLikelihood(drawn([0.25, 0.25, 0.75, 1], [0, 0, 0.125, 0.125]))
    expect(people).toHaveLength(1)
    expect(cellAt(mask.data, mask.width, 0.05, 0.05)).toBe(0)
  })

  it('finds nobody in an empty picture, or in a speck', () => {
    expect(peopleFromLikelihood(drawn()).people).toEqual([])
    const speck = peopleFromLikelihood(drawn([0.5, 0.5, 0.53125, 0.53125]))
    expect(speck.people).toEqual([])
    expect(speck.mask.data.every((value) => value === 0)).toBe(true)
  })

  it('keeps the soft edge, which places the outline between two cells', () => {
    const { mask } = peopleFromLikelihood(drawn([0.25, 0.25, 0.75, 1]).map((value) => value * 0.6))
    expect(cellAt(mask.data, mask.width, 0.5, 0.5)).toBe(153)
  })
})

describe('toLightInput', () => {
  it('lays the colors out one after the other, from 0 to 1, without the alpha', () => {
    expect([...toLightInput(Uint8ClampedArray.from([255, 0, 51, 9]), 1)].map((value) => Number(value.toFixed(3)))).toEqual([1, 0, 0.2])
  })
})
