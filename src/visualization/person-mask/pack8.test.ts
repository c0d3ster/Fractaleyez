import { describe, expect, it } from 'vitest'

import { toHalf, unpack8 } from './pack8'

const packOf = (header: object, scales: number[], codes: number[], rest: number[]): Uint8Array => {
  const text = new TextEncoder().encode(JSON.stringify(header))
  const packed = new Uint8Array(4 + text.length + 4 * scales.length + codes.length + rest.length)
  const view = new DataView(packed.buffer)
  view.setUint32(0, text.length, true)
  packed.set(text, 4)
  scales.forEach((scale, i) => view.setFloat32(4 + text.length + 4 * i, scale, true))
  packed.set(new Uint8Array(new Int8Array(codes).buffer), 4 + text.length + 4 * scales.length)
  packed.set(rest, packed.length - rest.length)
  return packed
}

describe('unpack8', () => {
  it('puts each weight back at its place, scaled by its channel, and copies everything else', () => {
    const header = { format: 'pack8', version: 1, size: 19, tensors: [[1, 4, 1, 2], [11, 2, 2, 1]] }
    const model = unpack8(packOf(header, [0.5, 2, 1], [2, 1, -2, -1, 1, -1], [9, 8, 7, 6, 5, 4, 3]))
    // At odd bytes: 1, 2, -1, -2, then two bytes of the file, then 1, -1.
    expect([...model]).toEqual([9, 0x00, 0x3c, 0x00, 0x40, 0x00, 0xbc, 0x00, 0xc0, 8, 7, 0x00, 0x3c, 0x00, 0xbc, 6, 5, 4, 3])
  })

  it('refuses a file that is something else', () => {
    expect(() => unpack8(packOf({ format: 'other', version: 1, size: 1, tensors: [] }, [], [], [1]))).toThrow('not a pack8 file')
  })
})

describe('toHalf', () => {
  it.each([
    ['one', 1, 0x3c00],
    ['a negative', -2.5, 0xc100],
    ['zero', 0, 0],
    ['the largest', 65504, 0x7bff],
    ['too large', 70000, 0x7c00],
    ['the smallest', 2 ** -24, 1],
    ['too small', 2 ** -26, 0],
    ['a tie that is already even', 1 + 2 ** -11, 0x3c00],
    ['a tie that rounds up to even', 1 + 3 * 2 ** -11, 0x3c02],
    ['a tiny one that rounds up into the normal range', 2 ** -14 - 2 ** -26, 0x0400],
  ])('rounds %s as NumPy does', (_name, value, bits) => {
    expect(toHalf(value)).toBe(bits)
  })
})
