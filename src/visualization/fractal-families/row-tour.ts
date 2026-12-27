// A tour for a Type whose shape is (amount, row): the real part runs 0 to 1, the imaginary part picks a picture by row (Bubbles' cell
// shapes, Tie Dye's patterns). Each row gets an equal share of the slider: the amount is 0 at the share's edges, where the rows fade
// into each other, and 1 in its middle. Dense stops keep a Switcheroo hop (a fixed number of stops) as small a move as on the other Types.
const STOPS_PER_ROW = 20
/** The part of a share, on each side of a boundary, over which the row changes, unless a Type asks for another. */
export const DEFAULT_ROW_FADE = 0.12
const smooth = (t: number): number => t * t * (3 - 2 * t)

/** The shape at `x` (0 to 1 along the tour) for rows 0 to `lastRow`. */
export const rowTourShape = (x: number, lastRow: number, fade = DEFAULT_ROW_FADE): readonly [number, number] => {
  const share = Math.min(lastRow, Math.floor(x * (lastRow + 1)))
  const local = x * (lastRow + 1) - share
  const amount = Math.sin(Math.PI * Math.max(0, Math.min(1, local)))
  // Near a boundary the row slides to the neighbor's, while the amount is near 0 on both sides.
  let row = share
  if (local < fade && share > 0) row = share - 0.5 + 0.5 * smooth(local / fade)
  if (local > 1 - fade && share < lastRow) row = share + 0.5 * smooth((local - (1 - fade)) / fade)
  return [amount, row]
}

/** The tour's stops, and the stop in the middle of each row's share (where its named shape sits). */
export const rowTour = (lastRow: number, fade = DEFAULT_ROW_FADE): { tour: readonly (readonly [number, number])[]; middle: (row: number) => number } => {
  const stopCount = STOPS_PER_ROW * (lastRow + 1) + 1
  return {
    tour: Array.from({ length: stopCount }, (_, k) => rowTourShape(k / (stopCount - 1), lastRow, fade)),
    middle: (row) => Math.round(((row + 0.5) / (lastRow + 1)) * (stopCount - 1)),
  }
}
