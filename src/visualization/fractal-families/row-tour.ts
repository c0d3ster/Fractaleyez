// A tour for a Type whose shape is (amount, row): the real part runs 0 to 1, the imaginary part picks a picture by row (Bubbles' cell
// shapes, Tie Dye's patterns). Each row gets an equal share of the slider: the amount is 0 at the share's edges, where the rows fade
// into each other, and 1 in its middle. Dense stops keep a Switcheroo hop (a fixed number of stops) as small a move as on the other Types.
const STOPS_PER_ROW = 20
/** The part of a share, on each side of a boundary, over which the row changes, unless a Type asks for another. */
export const DEFAULT_ROW_FADE = 0.12
const smooth = (t: number): number => t * t * (3 - 2 * t)

/** The amount across a row's share unless a Type gives its own (`across` 0 to 1): 0 at the share's edges, 1 in its middle. */
export const archAmount = (across: number): number => Math.sin(Math.PI * across)

/** The shape at `x` (0 to 1 along the tour) for rows 0 to `lastRow`. `amount` gives the real part across a row's share. */
export const rowTourShape = (x: number, lastRow: number, fade = DEFAULT_ROW_FADE, amount: (across: number) => number = archAmount): readonly [number, number] => {
  const share = Math.min(lastRow, Math.floor(x * (lastRow + 1)))
  const local = x * (lastRow + 1) - share
  // Near a boundary the row slides to the neighbor's, while the amount is near 0 on both sides.
  let row = share
  if (local < fade && share > 0) row = share - 0.5 + 0.5 * smooth(local / fade)
  if (local > 1 - fade && share < lastRow) row = share + 0.5 * smooth((local - (1 - fade)) / fade)
  return [amount(Math.max(0, Math.min(1, local))), row]
}

/** The tour's stops, and the stop in the middle of each row's share (where its named shape sits). */
export const rowTour = (lastRow: number, fade = DEFAULT_ROW_FADE, amount: (across: number) => number = archAmount): { tour: readonly (readonly [number, number])[]; middle: (row: number) => number } => {
  const stopCount = STOPS_PER_ROW * (lastRow + 1) + 1
  return {
    tour: Array.from({ length: stopCount }, (_, k) => rowTourShape(k / (stopCount - 1), lastRow, fade, amount)),
    middle: (row) => Math.round(((row + 0.5) / (lastRow + 1)) * (stopCount - 1)),
  }
}
