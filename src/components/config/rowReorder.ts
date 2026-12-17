// The geometry of dragging a row of a vertical list to another place. Positions count from the top.

export type RowBox = { top: number; height: number }

const middle = ({ top, height }: RowBox): number => top + height / 2

/** Where the row lands when dropped `offset` px from its place: past every row whose middle its leading edge has crossed. */
export const dropPosition = (rows: readonly RowBox[], from: number, offset: number): number => {
  const row = rows[from]
  if (!row) return from
  const top = row.top + offset
  const bottom = top + row.height
  const above = rows.slice(0, from).filter((other) => middle(other) > top).length
  const below = rows.slice(from + 1).filter((other) => middle(other) < bottom).length
  return offset < 0 ? from - above : from + below
}

/** How far the row at `position` moves to make room for the one dragged from `from` to `to`. */
export const rowShift = (rows: readonly RowBox[], position: number, from: number, to: number): number => {
  const [first, second] = rows
  const row = rows[from]
  if (!first || !second || !row) return 0
  const size = row.height + second.top - first.top - first.height
  if (position > from && position <= to) return -size
  if (position < from && position >= to) return size
  return 0
}
