import { bodyLean } from './body-lean'
import type { Mask, PersonShape } from './masks'

// Follows the head of the largest person in the picture, from each person's own grid (docs/prd/people-effects.md, Third eye). Pure: no
// picture, no GPU and no clock of its own. Tunnel and the Third eye read the head it gives, and Lean the whole body (bodyLean).

const EDGE = 128
/** A head is about this much taller than it is wide, as seen on the screen. */
const HEAD_ASPECT = 1.3
/** How far down a head its widest row can be, as a share of its height. */
const WIDEST_BY = 0.6
/** A row this much wider than the head above it is the shoulders. */
const SHOULDER_RATIO = 1.6
/** The narrowest a head is taken to be, in frame heights, so the first rows of one (a cell or two wide) are not measured against themselves. */
const MIN_HEAD = 0.03
/** The widest, as a share of the frame's height: a person with no neck to find (a cloak) is not all head. */
const MAX_HEAD = 0.6
/** Where the middle of the body is read for the tilt, in head heights below the top of the head: from the chest to the hips, below a raised arm. */
const TORSO = [1.6, 3.6] as const
/** With no head followed yet, how much a wider top counts against one further from the middle of the body: an arm is narrow, a head is not. */
const WIDTH_WEIGHT = 2

/** Another person takes over once they are this much larger, for this long (decided in #484). */
export const LARGER_RATIO = 1.25
export const LARGER_MS = 1000
/** How long the person followed can go unseen (the model missing them for a mask or two) before someone else is. */
export const LOST_MS = 300
/** How long a head that jumps is refused: an arm that beat it to the top of the outline. After that the head is looked for afresh. */
export const JUMP_MS = 400
/** Two boxes are the same person from one mask to the next when they share at least this much of their joint area. */
const SAME_PERSON = 0.15
/** The longest time counted between two masks, so a hidden tab is not a second of someone being larger. */
const MAX_STEP_MS = 500
/** How far a head may move between two masks, in its own widths: this much at once, and this much more per second. */
const JUMP_REACH = 0.6
const JUMP_SPEED = 6
/** How long the last lean is kept while none can be read (only the head and neck show), and how fast it then eases upright. */
export const TILT_HOLD_MS = 500
const TILT_RELEASE_HALF_LIFE_MS = 300

// Light, or the result trails the picture, which is held to the same frame as its mask.
const POSITION_HALF_LIFE_MS = 40
const TILT_HALF_LIFE_MS = 90
const PRESENCE_HALF_LIFE_MS = 180
// The lean moves the whole picture, so it is much calmer: eased twice over, it starts and stops gently instead of jerking.
const LEAN_HALF_LIFE_MS = 150

/** Where a head is in a frame. */
export type Head = {
  /** Its middle, as shares of the frame's width and height from the top left. Not mirrored. */
  x: number
  y: number
  /** How wide it is, in frame heights (so in the screen's proportions, not the stretched mask's). */
  width: number
  /**
   * How far the head is off the chest: the line from the middle of the chest to it, in radians clockwise from straight up as the frame is
   * drawn on the screen. Mirroring the picture flips its sign. The Third eye sits along it. It is quick, and an arm can throw it.
   */
  tilt: number
}

/** A head read from one mask. The tilt is null when too little of the body shows to tell. */
export type HeadReading = Omit<Head, 'tilt'> & { tilt: number | null }

/** The head as it is drawn this frame, and how much it counts: 0 with nobody there, 1 once someone has been for a moment. */
export type HeadPose = {
  head: Head | null
  presence: number
  /** How far the whole body leans (bodyLean), calmly: what Lean tilts the picture by. Radians clockwise, as the tilt. */
  lean: number
}

/** A stretch of one row that is on the person, in cells from the frame's left edge (a cell's middle is at its index plus a half). */
type Run = { left: number; right: number }

/** Where the outline lies between two neighbouring cells' middles, as a share of the way from the first: the soft values place it within a cell. */
const crossing = (from: number, to: number): number => (from === to ? 0.5 : Math.min(1, Math.max(0, (EDGE - from) / (to - from))))

const runsIn = ({ data, width }: Mask, row: number): Run[] => {
  const at = (column: number): number => data[row * width + column] ?? 0
  const runs: Run[] = []
  let start: number | null = null
  for (let column = 0; column <= width; column++) {
    const isOn = column < width && at(column) >= EDGE
    if (isOn && start === null) start = column === 0 ? 0 : column - 0.5 + crossing(at(column - 1), at(column))
    if (isOn || start === null) continue
    runs.push({ left: start, right: column === width ? width : column - 0.5 + crossing(at(column - 1), at(column)) })
    start = null
  }
  return runs
}

const overlaps = (a: Run, b: Run): boolean => a.left < b.right && b.left < a.right
const widthOf = ({ left, right }: Run): number => right - left
const middleOf = ({ left, right }: Run): number => (left + right) / 2
const widest = (runs: readonly Run[]): Run | null => runs.reduce<Run | null>((best, run) => (best && widthOf(best) >= widthOf(run) ? best : run), null)

/** The run in each row below `run` that carries on from the one above, the widest where the outline forks. */
const chainFrom = (rows: readonly Run[][], row: number, run: Run): Run[] => {
  const chain = [run]
  for (let next = row + 1; next < rows.length; next++) {
    const above = chain[chain.length - 1]
    const below = above && widest((rows[next] ?? []).filter((candidate) => overlaps(candidate, above)))
    if (!below) break
    chain.push(below)
  }
  return chain
}

/** The row, with a fraction, where the outline's top is over `run`. */
const topOf = ({ data, width }: Mask, row: number, { left, right }: Run): number => {
  if (row === 0) return 0
  let best = 0
  let above = 0
  for (let column = Math.max(0, Math.floor(left)); column < Math.min(width, Math.ceil(right)); column++) {
    const value = data[row * width + column] ?? 0
    if (value <= best) continue
    best = value
    above = data[(row - 1) * width + column] ?? 0
  }
  return row - 0.5 + crossing(above, best)
}

/** The head at the top of a chain of runs that starts in `row`, with the body's lean, or null when there is too little of it. */
const headOf = (cells: Mask, aspect: number, row: number, chain: readonly Run[]): HeadReading | null => {
  const [first] = chain
  if (!first) return null
  const cellWidth = aspect / cells.width
  const cellHeight = 1 / cells.height
  const top = topOf(cells, row, first)
  // The middle of a row of the chain, in frame heights below the top of the outline.
  const depthOf = (index: number): number => (row + index + 0.5 - top) * cellHeight
  let headWidth = 0
  let headRows = 0
  for (const run of chain) {
    const width = widthOf(run) * cellWidth
    const depth = depthOf(headRows)
    const scale = Math.max(headWidth, MIN_HEAD)
    const isShoulders = width > SHOULDER_RATIO * scale && depth > 0.6 * scale
    if (headRows > 0 && (isShoulders || depth - cellHeight / 2 >= HEAD_ASPECT * scale)) break
    // A head is widest about halfway down. Below that a wider row is the neck running into the shoulders, which must not count as head.
    if (depth <= WIDEST_BY * HEAD_ASPECT * scale) headWidth = Math.max(headWidth, width)
    headRows++
  }
  headWidth = Math.min(headWidth, MAX_HEAD)
  if (headWidth <= 0) return null
  const headHeight = Math.min((row + headRows - top) * cellHeight, HEAD_ASPECT * headWidth)
  let weight = 0
  let sum = 0
  chain.slice(0, headRows).forEach((run, index) => {
    if (index > 0 && depthOf(index) > headHeight) return
    weight += widthOf(run)
    sum += middleOf(run) * widthOf(run)
  })
  if (weight <= 0) return null
  const x = sum / weight
  const y = top + headHeight / cellHeight / 2
  const torso = chain
    .map((run, index) => ({ run, index, depth: depthOf(index) }))
    .filter(({ depth }) => depth >= TORSO[0] * HEAD_ASPECT * headWidth && depth <= TORSO[1] * HEAD_ASPECT * headWidth)
  const torsoX = torso.reduce((total, { run }) => total + middleOf(run), 0) / torso.length
  const torsoY = torso.reduce((total, { index }) => total + row + index + 0.5, 0) / torso.length
  const tilt = torso.length >= 2 ? Math.atan2((x - torsoX) * cellWidth, (torsoY - y) * cellHeight) : null
  return { x: x / cells.width, y: y / cells.height, width: headWidth, tilt }
}

/** How far apart two heads are, in frame heights. */
const distance = (a: Pick<Head, 'x' | 'y'>, b: Pick<Head, 'x' | 'y'>, aspect: number): number => Math.hypot((a.x - b.x) * aspect, a.y - b.y)

/**
 * The head of one person, from their own grid. `aspect` is the width of the frame over its height as it is drawn, since the mask is
 * stretched over it. Every top of the outline could be the head: a raised arm makes one too. With `near` (where the head was) the closest
 * top is taken, and without it the one over the middle of the body, a wide one before a narrow one.
 */
export const findHead = (cells: Mask, aspect: number, near: Pick<Head, 'x' | 'y'> | null = null): HeadReading | null => {
  const rows = Array.from({ length: cells.height }, (_, row) => runsIn(cells, row))
  const heads = rows.flatMap((runs, row) => runs
    .filter((run) => row === 0 || !(rows[row - 1] ?? []).some((above) => overlaps(above, run)))
    .map((run) => headOf(cells, aspect, row, chainFrom(rows, row, run))))
    .filter((head): head is HeadReading => head !== null)
  if (near) return heads.reduce<HeadReading | null>((best, head) => (best && distance(best, near, aspect) <= distance(head, near, aspect) ? best : head), null)
  const filled = rows.map(widest).filter((run): run is Run => run !== null)
  const lower = filled.slice(Math.floor(filled.length / 2))
  if (lower.length === 0) return null
  const bodyX = lower.reduce((total, run) => total + middleOf(run), 0) / lower.length / cells.width
  const score = ({ x, width }: HeadReading): number => Math.abs(x - bodyX) * aspect - WIDTH_WEIGHT * width
  return heads.reduce<HeadReading | null>((best, head) => (best && score(best) <= score(head) ? best : head), null)
}

/** How many cells of a grid are on the person. */
export const areaOf = ({ data }: Mask): number => data.reduce((count, value) => count + (value >= EDGE ? 1 : 0), 0)

type Box = PersonShape['box']

/** How much of their joint area two boxes share, from 0 to 1. */
const sharedArea = ([aLeft, aTop, aRight, aBottom]: Box, [bLeft, bTop, bRight, bBottom]: Box): number => {
  const shared = Math.max(0, Math.min(aRight, bRight) - Math.max(aLeft, bLeft)) * Math.max(0, Math.min(aBottom, bBottom) - Math.max(aTop, bTop))
  const joint = (aRight - aLeft) * (aBottom - aTop) + (bRight - bLeft) * (bBottom - bTop) - shared
  return joint > 0 ? shared / joint : 0
}

const follow = (deltaMs: number, halfLifeMs: number): number => 1 - Math.pow(0.5, Math.max(0, deltaMs) / halfLifeMs)

type Sized = { shape: PersonShape; area: number }

/**
 * Keeps to one person and follows their head. `step` takes each new mask's people, and `ease` moves what is drawn toward the newest head
 * once per drawn frame. It stays with the person it has until they leave or someone else is clearly larger for a second, and it refuses a
 * head that jumps, which is an arm raised past it.
 */
export class HeadTracker {
  private followed: Box | null = null
  private head: Head | null = null
  private shown: Head | null = null
  private presence = 0
  private lean: number | null = null
  // The lean eased once, and again.
  private easedLean: number | null = null
  private shownLean = 0
  private steppedAt: number | null = null
  private unseenMs = 0
  private largerMs = 0
  private jumpMs = 0
  // How long went by without a look at the head since it was last taken: masks that missed the person. It may have moved all that time.
  private missedMs = 0
  private untiltedMs = 0

  /** The people of a new mask (PersonShape), with the frame's proportions as drawn and when its picture came, in ms. */
  step = (people: readonly PersonShape[], aspect: number, at: number): void => {
    const elapsed = this.steppedAt === null ? 0 : Math.min(Math.max(at - this.steppedAt, 0), MAX_STEP_MS)
    this.steppedAt = at
    const sized = people.map((shape) => ({ shape, area: areaOf(shape.cells) })).filter(({ area }) => area > 0)
    const person = this.pick(sized, elapsed)
    if (!person) {
      this.missedMs += elapsed
      return
    }
    this.followed = person.shape.box
    this.lean = bodyLean(person.shape.cells, aspect) ?? this.lean
    this.read(person.shape.cells, aspect, elapsed)
  }

  /** Moves the drawn head toward the newest one, lightly, and fades it in or out. Once per drawn frame. */
  ease = (deltaMs: number): HeadPose => {
    const { head } = this
    this.presence += ((head ? 1 : 0) - this.presence) * follow(deltaMs, PRESENCE_HALF_LIFE_MS)
    if (head) {
      const from = this.shown ?? head
      const move = follow(deltaMs, POSITION_HALF_LIFE_MS)
      this.shown = {
        x: from.x + (head.x - from.x) * move,
        y: from.y + (head.y - from.y) * move,
        width: from.width + (head.width - from.width) * move,
        tilt: from.tilt + (head.tilt - from.tilt) * follow(deltaMs, TILT_HALF_LIFE_MS),
      }
    }
    if (this.lean !== null) {
      // The first person's lean is taken as it is: nothing shows yet for it to move from.
      const isFirst = this.easedLean === null
      const move = isFirst ? 1 : follow(deltaMs, LEAN_HALF_LIFE_MS)
      this.easedLean = (this.easedLean ?? 0) + (this.lean - (this.easedLean ?? 0)) * move
      this.shownLean += (this.easedLean - this.shownLean) * move
    }
    return { head: this.shown, presence: this.presence, lean: this.shownLean }
  }

  /**
   * The picture is now drawn the other way round (the camera after a clip, or back): what is drawn is turned over with it, so it stays where
   * it is on the screen and eases from there.
   */
  mirror = (): void => {
    if (this.shown) this.shown = { ...this.shown, x: 1 - this.shown.x, tilt: -this.shown.tilt }
    this.shownLean = -this.shownLean
    if (this.easedLean !== null) this.easedLean = -this.easedLean
    if (this.lean !== null) this.lean = -this.lean
  }

  /** Starts over, for another picture (a change of clip or camera): nobody is followed, and what is drawn fades out from where it is. */
  reset = (): void => {
    this.followed = null
    this.head = null
    this.steppedAt = null
    this.unseenMs = 0
    this.largerMs = 0
    this.jumpMs = 0
    this.missedMs = 0
    this.untiltedMs = 0
  }

  /** Who to follow in this mask: the same person as before unless they left or someone is clearly larger, else the largest. Null to wait. */
  private pick = (sized: readonly Sized[], elapsed: number): Sized | null => {
    const largest = sized.reduce<Sized | null>((best, person) => (best && best.area >= person.area ? best : person), null)
    const { followed } = this
    const same = followed && sized.reduce<Sized | null>((best, person) => {
      const shared = sharedArea(person.shape.box, followed)
      return shared >= SAME_PERSON && (!best || shared > sharedArea(best.shape.box, followed)) ? person : best
    }, null)
    if (followed && !same) {
      // The model can miss someone for a mask or two: the head stays where it was meanwhile.
      this.unseenMs += elapsed
      if (this.unseenMs < LOST_MS) return null
    }
    this.unseenMs = 0
    if (same && largest) {
      this.largerMs = largest.area > LARGER_RATIO * same.area ? this.largerMs + elapsed : 0
      if (this.largerMs < LARGER_MS) return same
    }
    // Someone else, or nobody: their head is looked for afresh, not near the last one.
    this.largerMs = 0
    this.jumpMs = 0
    this.missedMs = 0
    this.untiltedMs = 0
    this.head = null
    this.followed = null
    return largest
  }

  /** The lean while none can be read: the last one for a moment, then less and less of it. */
  private heldTilt = (tilt: number, elapsed: number): number => {
    this.untiltedMs += elapsed
    return this.untiltedMs <= TILT_HOLD_MS ? tilt : tilt * (1 - follow(elapsed, TILT_RELEASE_HALF_LIFE_MS))
  }

  private read = (cells: Mask, aspect: number, elapsed: number): void => {
    const last = this.head
    let found = findHead(cells, aspect, last)
    if (!found) {
      this.missedMs += elapsed
      return
    }
    // The masks a head is refused in do not add up here, or an arm that stays would be let in before JUMP_MS.
    if (last && distance(found, last, aspect) > last.width * (JUMP_REACH + (JUMP_SPEED * (elapsed + this.missedMs)) / 1000)) {
      this.jumpMs += elapsed
      if (this.jumpMs < JUMP_MS) return
      // It has stayed away, so the head really is elsewhere (or was never there): look for it as if for the first time.
      found = findHead(cells, aspect) ?? found
    }
    this.jumpMs = 0
    this.missedMs = 0
    this.head = { ...found, tilt: found.tilt ?? this.heldTilt(last?.tilt ?? 0, elapsed) }
    if (found.tilt !== null) this.untiltedMs = 0
  }
}
