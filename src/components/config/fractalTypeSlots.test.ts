import { describe, expect, it } from 'vitest'
import { FRACTAL_FAMILIES } from '../../visualization/fractal-families'
import { typeSlots } from './fractalTypeSlots'

const rows = (count: number, grouped = 3): (1 | 2)[] => Array.from({ length: count }, (_, i) => (i < grouped ? 1 : 2))
const place = (count: number): string[] => typeSlots(rows(count).map((pickerRow) => ({ pickerRow }))).map(({ row, column }) => `${row}:${column}`)

describe('the Type picker slots', () => {
  it('keeps the grouped Types side by side on the top row', () => {
    const slots = typeSlots(FRACTAL_FAMILIES)
    const grouped = FRACTAL_FAMILIES.flatMap((family, i) => (family.pickerRow === 1 ? [slots[i]!] : []))
    expect(grouped).toEqual([{ row: 1, column: 1 }, { row: 1, column: 2 }, { row: 1, column: 3 }])
  })

  it('fills every slot, whatever the number of Types', () => {
    for (let count = 3; count <= 14; count++) {
      const slots = place(count)
      expect(new Set(slots).size).toBe(count)
      const columns = Math.max(3, Math.ceil(count / 2))
      const all = Array.from({ length: columns }, (_, c) => [`1:${c + 1}`, `2:${c + 1}`]).flat()
      // No slot is skipped: only the last slots in filling order (under the group, then the last column's bottom) can be empty.
      const empty = all.filter((slot) => !slots.includes(slot))
      expect(empty.length).toBe(columns * 2 - count)
      if (count >= 6) expect(empty.every((slot) => slot === `2:${columns}`)).toBe(true)
    }
  })

  it('puts the Types past the group under it first, then column by column', () => {
    expect(place(8)).toEqual(['1:1', '1:2', '1:3', '2:1', '2:2', '2:3', '1:4', '2:4'])
  })
})
