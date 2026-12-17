// The geometry of dragging an item of a list to another place, along the one axis the list runs: the sidebar's rows down it, the expanded
// view's columns across it. Positions count from the start (the top, or the left).

export type RowBox = { start: number; size: number }

const middle = ({ start, size }: RowBox): number => start + size / 2

/** Where the row lands when dropped `offset` px from its place: past every row whose middle its leading edge has crossed. */
export const dropPosition = (rows: readonly RowBox[], from: number, offset: number): number => {
  const row = rows[from]
  if (!row) return from
  const start = row.start + offset
  const end = start + row.size
  const before = rows.slice(0, from).filter((other) => middle(other) > start).length
  const after = rows.slice(from + 1).filter((other) => middle(other) < end).length
  return offset < 0 ? from - before : from + after
}

/** How far the row at `position` moves to make room for the one dragged from `from` to `to`. */
export const rowShift = (rows: readonly RowBox[], position: number, from: number, to: number): number => {
  const [first, second] = rows
  const row = rows[from]
  if (!first || !second || !row) return 0
  const size = row.size + second.start - first.start - first.size
  if (position > from && position <= to) return -size
  if (position < from && position >= to) return size
  return 0
}
