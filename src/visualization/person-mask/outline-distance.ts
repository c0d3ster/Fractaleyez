import type { Mask } from './masks'

/** The mask value on the outline. Above it is a person. */
const EDGE = 128
/** What a frame with no outline in it reads everywhere, in screen heights: further than anything reaches. */
export const NO_OUTLINE = 4

/**
 * How far every cell of a mask is from the people's outline, in heights of the picture: positive off a person, negative on one, 0 on the outline.
 * The mask lies over the whole picture, whose `aspect` is as it is drawn, so a cell is `aspect / width` wide and `1 / height` tall, and a distance is the same length
 * on screen whichever way it points. With nobody in the mask it is `NO_OUTLINE` everywhere, and `-NO_OUTLINE` with a person all over it.
 *
 * The outline is where the soft mask crosses its middle value between two neighbouring cells, found between them in proportion, so it is
 * not tied to the grid. Each cell then takes the nearest of those points from its neighbours, in two sweeps (an 8-point sequential distance
 * transform), and the result is smoothed once, since the mask is far coarser than the screen and lines are drawn from it.
 * It is made once per mask (docs/prd/people-effects.md, How it draws), and costs a few hundred thousand steps at 78 by 78.
 *
 * `out` is filled and returned when it is given and the right size, so a caller can keep one array.
 */
export const outlineDistance = ({ data, width, height }: Mask, aspect: number, out?: Float32Array): Float32Array => {
  const size = width * height
  const result = out?.length === size ? out : new Float32Array(size)
  const cellX = aspect / width
  const cellY = 1 / height
  // The nearest outline point each cell knows of, as its offset from the cell's center, and that distance squared.
  const offsetX = new Float32Array(size)
  const offsetY = new Float32Array(size)
  const nearest = new Float32Array(size).fill(Infinity)
  const valueAt = (index: number): number => data[index] ?? 0

  const offer = (index: number, x: number, y: number): void => {
    const distance = x * x + y * y
    if (distance >= (nearest[index] ?? 0)) return
    nearest[index] = distance
    offsetX[index] = x
    offsetY[index] = y
  }

  /** Marks the outline between two neighbouring cells, `stepX` and `stepY` apart, when it runs between them. */
  const seed = (from: number, to: number, stepX: number, stepY: number): void => {
    const a = valueAt(from)
    const b = valueAt(to)
    if ((a >= EDGE) === (b >= EDGE)) return
    const share = (EDGE - a) / (b - a)
    offer(from, stepX * share, stepY * share)
    offer(to, stepX * (share - 1), stepY * (share - 1))
  }

  let hasOutline = false
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const index = row * width + column
      if (column + 1 < width) seed(index, index + 1, cellX, 0)
      if (row + 1 < height) seed(index, index + width, 0, cellY)
      hasOutline ||= nearest[index] !== Infinity
    }
  }
  if (!hasOutline) return result.fill(valueAt(0) >= EDGE ? -NO_OUTLINE : NO_OUTLINE)

  /** Takes the neighbour's point when it is nearer than the cell's own. */
  const take = (row: number, column: number, stepColumn: number, stepRow: number): void => {
    const otherColumn = column + stepColumn
    const otherRow = row + stepRow
    if (otherColumn < 0 || otherColumn >= width || otherRow < 0 || otherRow >= height) return
    const other = otherRow * width + otherColumn
    if (nearest[other] === Infinity) return
    offer(row * width + column, (offsetX[other] ?? 0) + stepColumn * cellX, (offsetY[other] ?? 0) + stepRow * cellY)
  }

  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      take(row, column, -1, 0)
      take(row, column, -1, -1)
      take(row, column, 0, -1)
      take(row, column, 1, -1)
    }
    for (let column = width - 1; column >= 0; column--) take(row, column, 1, 0)
  }
  for (let row = height - 1; row >= 0; row--) {
    for (let column = width - 1; column >= 0; column--) {
      take(row, column, 1, 0)
      take(row, column, 1, 1)
      take(row, column, 0, 1)
      take(row, column, -1, 1)
    }
    for (let column = 0; column < width; column++) take(row, column, -1, 0)
  }

  const signed = new Float32Array(size)
  for (let index = 0; index < size; index++) {
    signed[index] = Math.min(Math.sqrt(nearest[index] ?? 0), NO_OUTLINE) * (valueAt(index) >= EDGE ? -1 : 1)
  }
  return smooth(signed, width, height, result)
}

/** A 3 by 3 blur with weights 1 2 1 each way. At the mask's own border the cell there counts for the one beyond it. */
const smooth = (source: Float32Array, width: number, height: number, out: Float32Array): Float32Array => {
  const across = new Float32Array(source.length)
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const index = row * width + column
      const left = source[column > 0 ? index - 1 : index] ?? 0
      const right = source[column + 1 < width ? index + 1 : index] ?? 0
      across[index] = (left + 2 * (source[index] ?? 0) + right) / 4
    }
  }
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const index = row * width + column
      const above = across[row > 0 ? index - width : index] ?? 0
      const below = across[row + 1 < height ? index + width : index] ?? 0
      out[index] = (above + 2 * (across[index] ?? 0) + below) / 4
    }
  }
  return out
}
