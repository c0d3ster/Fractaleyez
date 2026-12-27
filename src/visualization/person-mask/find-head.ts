import { bodyLean } from './body-lean'
import type { Mask } from './masks'

// Finds the head in one person's outline by its shape: a filled oval with nothing around its top and sides. A raised hand or a strand of
// hair is too thin to fill the oval, and a chest or a raised shoulder has more of the person around it. So it needs no neck to see where
// the head ends, which shoulders that go up, a turn or long hair hide.

const EDGE = 128
/** A head is about this much taller than it is wide, as seen on the screen. */
export const HEAD_ASPECT = 1.25
/** The sizes tried with no head to go by: half the head's width, as shares of the side of a square as large as the person's outline. */
const SIZES = [0.1, 0.13, 0.16, 0.2, 0.25, 0.3, 0.37, 0.45] as const
/** The size a head most often has there, from the whole person to the shoulders up, and how much one far from it counts against. */
const USUAL_SIZE = 0.18
const SIZE_WEIGHT = 0.2
/** With a head to go by, how far its size can move in one mask. */
const STEPS = [0.88, 1, 1.13] as const
/** How much of the oval has to be on the person. */
const MIN_FILLED = 0.6
/** How much it counts against a place that it is off the line the body leans along, and below the top of the person (in the same sides). */
const SIDE_WEIGHT = 0.25
const DROP_WEIGHT = 0.25
/** How much it counts against a place that it is away from the last head, per half width, and how many of those at most. */
const AWAY_WEIGHT = 0.08
const MAX_AWAY = 3
/** Where the chest is read for the tilt, in head heights below the middle of the head, and how far to its sides, in head widths. */
const CHEST = [1, 3] as const
const CHEST_REACH = 1.5
/** About how many places are tried: someone close up fills far more cells, so only every second or third row and column is, which their large head can't hide between. */
const PLACES = 150
/** How often the best place is looked for again in between, half as far each time. */
const REFINEMENTS = 3
const GROW = 1.13

/** A head read from one mask. */
export type HeadReading = {
  /** Its middle, as shares of the frame's width and height from the top left. Not mirrored. */
  x: number
  y: number
  /** How wide it is, in frame heights (so in the screen's proportions, not the stretched mask's). */
  width: number
  /** The line from the chest to the head, in radians clockwise from straight up. Null when too little of the chest shows to tell. */
  tilt: number | null
}

type Spot = { across: number; up: number }

/** Spots on an arc around the middle of a head, `reach` half widths out, up to `span` to either side of straight up. */
const arc = (reach: number, count: number, span: number): Spot[] => Array.from({ length: count }, (_, index) => {
  const angle = span * ((2 * index) / (count - 1) - 1)
  return { across: reach * Math.sin(angle), up: reach * HEAD_ASPECT * Math.cos(angle) }
})
const INSIDE: readonly Spot[] = [{ across: 0, up: 0 }, ...arc(0.45, 7, Math.PI).slice(1), ...arc(0.85, 13, Math.PI).slice(1)]
const AROUND: readonly Spot[] = [1.3, 1.6].flatMap((reach) => arc(reach, 11, (100 * Math.PI) / 180))

/** How much of a mask is on the person at a place in frame heights, from 0 to 1, placed between the cells. */
const reader = ({ data, width, height }: Mask, aspect: number) => (x: number, y: number, beyond: 'empty' | 'edge'): number => {
  const column = (x / aspect) * width - 0.5
  const row = y * height - 0.5
  if (beyond === 'empty' && (column < -0.5 || row < -0.5 || column > width - 0.5 || row > height - 0.5)) return 0
  const inColumn = Math.min(width - 1, Math.max(0, column))
  const inRow = Math.min(height - 1, Math.max(0, row))
  const left = Math.floor(inColumn)
  const top = Math.floor(inRow)
  const right = Math.min(width - 1, left + 1)
  const bottom = Math.min(height - 1, top + 1)
  const overRow = (at: number): number => (data[at * width + left] ?? 0) * (1 - inColumn + left) + (data[at * width + right] ?? 0) * (inColumn - left)
  const value = overRow(top) * (1 - inRow + top) + overRow(bottom) * (inRow - top)
  return Math.min(1, Math.max(0, (value - EDGE) / 85 + 0.5))
}

type Place = { x: number; y: number; half: number; score: number }

/**
 * The head of one person, from their own grid, or null when nothing in it looks like one. `aspect` is the width of the frame over its
 * height as it is drawn, since the mask is stretched over it. With `near`, the last head, its size only moves a little and a place close
 * to it is preferred.
 */
export const findHead = (cells: Mask, aspect: number, near: Pick<HeadReading, 'x' | 'y' | 'width'> | null = null): HeadReading | null => {
  const lean = bodyLean(cells, aspect)
  if (lean === null) return null
  const [sin, cos] = [Math.sin(lean), Math.cos(lean)]
  const body: { x: number; y: number }[] = []
  cells.data.forEach((value, index) => {
    if (value >= EDGE) body.push({ x: (((index % cells.width) + 0.5) / cells.width) * aspect, y: (Math.floor(index / cells.width) + 0.5) / cells.height })
  })
  const middle = {
    x: body.reduce((sum, { x }) => sum + x, 0) / body.length,
    y: body.reduce((sum, { y }) => sum + y, 0) / body.length,
  }
  // How far a place is up the line the body leans along, and to the right of it.
  const upOf = ({ x, y }: { x: number; y: number }): number => (x - middle.x) * sin - (y - middle.y) * cos
  const sideOf = ({ x, y }: { x: number; y: number }): number => (x - middle.x) * cos + (y - middle.y) * sin
  const top = body.reduce((highest, place) => Math.max(highest, upOf(place)), -Infinity)
  const side = Math.sqrt((body.length / (cells.width * cells.height)) * aspect)
  const read = reader(cells, aspect)
  const share = (spots: readonly Spot[], x: number, y: number, half: number, beyond: 'empty' | 'edge'): number => {
    let sum = 0
    for (const { across, up } of spots) sum += read(x + half * (across * cos + up * sin), y + half * (across * sin - up * cos), beyond)
    return sum / spots.length
  }
  const last = near && { x: near.x * aspect, y: near.y, half: near.width / 2 }

  /** How much a place looks like the head, or null when it doesn't, or can't be better than `least`. */
  const scoreOf = (x: number, y: number, half: number, least: number): number | null => {
    const place = { x, y }
    const off = (SIDE_WEIGHT * Math.abs(sideOf(place)) + DROP_WEIGHT * (top - upOf(place))) / side
    const away = last ? AWAY_WEIGHT * Math.min(MAX_AWAY, Math.hypot(x - last.x, y - last.y) / last.half) : 0
    const size = Math.log(half / side / USUAL_SIZE)
    const favor = SIZE_WEIGHT * (size - size ** 2) - off - away
    // Reading the mask is the slow part, so it is left out where a full oval with nothing around it would not be enough.
    if (1 + favor <= least) return null
    const filled = share(INSIDE, x, y, half, 'edge')
    if (filled < MIN_FILLED || filled + favor <= least) return null
    return filled + favor - share(AROUND, x, y, half, 'empty')
  }

  const halves = last ? STEPS.map((step) => step * last.half) : SIZES.map((size) => size * side)
  let best: Place | null = null
  const consider = (x: number, y: number, half: number): void => {
    const least = best?.score ?? -Infinity
    const score = scoreOf(x, y, half, least)
    if (score !== null && score > least) best = { x, y, half, score }
  }
  // From the top down, where the head most likely is: the sooner a good place is found, the more of the rest is skipped.
  const upper = body.filter((place) => upOf(place) >= 0)
  const stride = Math.max(1, Math.floor(Math.sqrt(upper.length / PLACES)))
  const isTried = ({ x, y }: { x: number; y: number }): boolean => Math.floor((x / aspect) * cells.width) % stride === 0 && Math.floor(y * cells.height) % stride === 0
  for (const place of upper.filter(isTried).sort((a, b) => upOf(b) - upOf(a))) {
    halves.forEach((half) => consider(place.x, place.y, half))
  }
  const found = (): Place | null => best
  for (let pass = 1; pass <= REFINEMENTS; pass++) {
    const from = found()
    if (!from) return null
    const [stepX, stepY] = [(stride * aspect) / cells.width / 2 ** pass, stride / cells.height / 2 ** pass]
    for (const across of [-1, 0, 1]) for (const down of [-1, 0, 1]) consider(from.x + across * stepX, from.y + down * stepY, from.half)
    // The sizes tried are about a quarter apart.
    if (!last) for (const grow of [1 / GROW, GROW]) consider(from.x, from.y, from.half * grow ** (1 / 2 ** (pass - 1)))
  }
  const head = found()
  if (!head) return null

  const headHeight = 2 * HEAD_ASPECT * head.half
  const chest = body.filter((place) => {
    const below = upOf(head) - upOf(place)
    return below >= CHEST[0] * headHeight && below <= CHEST[1] * headHeight && Math.abs(sideOf(place) - sideOf(head)) <= CHEST_REACH * 2 * head.half
  })
  const chestX = chest.reduce((sum, { x }) => sum + x, 0) / chest.length
  const chestY = chest.reduce((sum, { y }) => sum + y, 0) / chest.length
  // A sliver of the chest is its top edge, which says nothing.
  const isChestThere = chest.length / (cells.width * cells.height) * aspect >= (2 * head.half) ** 2
  return { x: head.x / aspect, y: head.y, width: 2 * head.half, tilt: isChestThere ? Math.atan2(head.x - chestX, chestY - head.y) : null }
}
