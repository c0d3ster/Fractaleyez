import { describe, expect, it } from 'vitest'

import { dropPosition, RowBox, rowShift } from './rowReorder'

// Four 40px rows with 8px between them.
const rows: RowBox[] = [0, 48, 96, 144].map((start) => ({ start, size: 40 }))

describe('dropPosition', () => {
  it('stays put until the leading edge crosses the middle of the next row', () => {
    expect(dropPosition(rows, 1, 0)).toBe(1)
    expect(dropPosition(rows, 1, 28)).toBe(1)
    expect(dropPosition(rows, 1, 29)).toBe(2)
    expect(dropPosition(rows, 1, -28)).toBe(1)
    expect(dropPosition(rows, 1, -29)).toBe(0)
  })

  it('goes to either end and no further', () => {
    expect(dropPosition(rows, 0, 1000)).toBe(3)
    expect(dropPosition(rows, 3, -1000)).toBe(0)
    expect(dropPosition(rows, 3, 1000)).toBe(3)
    expect(dropPosition(rows, 0, -1000)).toBe(0)
  })

  it('measures an open row by its own height', () => {
    const open: RowBox[] = [{ start: 0, size: 300 }, { start: 308, size: 40 }, { start: 356, size: 40 }]
    expect(dropPosition(open, 0, 30)).toBe(1)
    expect(dropPosition(open, 1, -100)).toBe(1)
    expect(dropPosition(open, 1, -160)).toBe(0)
  })
})

describe('rowShift', () => {
  it('moves the rows passed by the dragged row plus the gap, and leaves the rest', () => {
    expect([1, 2, 3].map((position) => rowShift(rows, position, 0, 2))).toEqual([-48, -48, 0])
    expect([0, 1, 2].map((position) => rowShift(rows, position, 3, 1))).toEqual([0, 48, 48])
  })
})
