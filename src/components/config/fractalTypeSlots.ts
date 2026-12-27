import type { FractalFamily } from '../../visualization/fractal-families'

export type TypeSlot = { row: 1 | 2; column: number }

/**
 * Where each Type sits in the two-row picker (three columns showing, more scrolling in from the side), in the order of `families`.
 * The Types kept together (`pickerRow` 1: z² + c and its powers) take the top row from the left. The others fill every slot left:
 * under the group first, left to right, then column by column (top, then bottom) past it. So no slot is skipped, and the group
 * stays side by side however many Types there are.
 */
export const typeSlots = (families: readonly Pick<FractalFamily, 'pickerRow'>[]): TypeSlot[] => {
  const grouped = families.filter((family) => family.pickerRow === 1).length
  let groupSeen = 0
  let othersSeen = 0
  return families.map((family) => {
    if (family.pickerRow === 1) return { row: 1, column: ++groupSeen }
    const place = othersSeen++
    if (place < grouped) return { row: 2, column: place + 1 }
    const past = place - grouped
    return { row: past % 2 === 0 ? 1 : 2, column: grouped + 1 + Math.floor(past / 2) }
  })
}
