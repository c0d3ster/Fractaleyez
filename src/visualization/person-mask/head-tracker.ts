import { bodyLean } from './body-lean'
import { findHead } from './find-head'
import type { Mask, PersonShape } from './masks'

// Follows the head of the largest person in the picture, from each person's own grid (docs/prd/people-effects.md, Third eye). Pure: no
// picture, no GPU and no clock of its own. Tunnel and the Third eye read the head it gives, and Lean the whole body (bodyLean).

const EDGE = 128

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
// Tunnel moves the whole picture too: between the two.
const CALM_HALF_LIFE_MS = 60
/** A head's size barely changes, so it follows what is read slowly: only someone coming closer moves it. */
const WIDTH_HALF_LIFE_MS = 400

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

type Place = Pick<Head, 'x' | 'y'>

/** The head as it is drawn this frame, and how much it counts: 0 with nobody there, 1 once someone has been for a moment. */
export type HeadPose = {
  head: Head | null
  presence: number
  /** The middle of the head, calmly: what Tunnel follows. */
  calm: Place | null
  /** How far the whole body leans (bodyLean), calmly: what Lean tilts the picture by. Radians clockwise, as the tilt. */
  lean: number
}

/** How far apart two heads are, in frame heights. */
const distance = (a: Pick<Head, 'x' | 'y'>, b: Pick<Head, 'x' | 'y'>, aspect: number): number => Math.hypot((a.x - b.x) * aspect, a.y - b.y)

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

const toward = (from: Place, to: Place, move: number): Place => ({ x: from.x + (to.x - from.x) * move, y: from.y + (to.y - from.y) * move })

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
  // The head's place eased once, and again.
  private easedPlace: Place | null = null
  private calm: Place | null = null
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
    if (head) {
      const move = follow(deltaMs, CALM_HALF_LIFE_MS)
      this.easedPlace = toward(this.easedPlace ?? head, head, move)
      this.calm = toward(this.calm ?? head, this.easedPlace, move)
    }
    if (this.lean !== null) {
      // The first person's lean is taken as it is: nothing shows yet for it to move from.
      const isFirst = this.easedLean === null
      const move = isFirst ? 1 : follow(deltaMs, LEAN_HALF_LIFE_MS)
      this.easedLean = (this.easedLean ?? 0) + (this.lean - (this.easedLean ?? 0)) * move
      this.shownLean += (this.easedLean - this.shownLean) * move
    }
    return { head: this.shown, presence: this.presence, calm: this.calm, lean: this.shownLean }
  }

  /**
   * The picture is now drawn the other way round (the camera after a clip, or back): what is drawn is turned over with it, so it stays where
   * it is on the screen and eases from there.
   */
  mirror = (): void => {
    if (this.shown) this.shown = { ...this.shown, x: 1 - this.shown.x, tilt: -this.shown.tilt }
    if (this.easedPlace) this.easedPlace = { ...this.easedPlace, x: 1 - this.easedPlace.x }
    if (this.calm) this.calm = { ...this.calm, x: 1 - this.calm.x }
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
    let isAfresh = !last
    if (last && distance(found, last, aspect) > last.width * (JUMP_REACH + (JUMP_SPEED * (elapsed + this.missedMs)) / 1000)) {
      this.jumpMs += elapsed
      if (this.jumpMs < JUMP_MS) return
      // It has stayed away, so the head really is elsewhere (or was never there): look for it as if for the first time.
      found = findHead(cells, aspect) ?? found
      isAfresh = true
    }
    this.jumpMs = 0
    this.missedMs = 0
    const width = last && !isAfresh ? last.width + (found.width - last.width) * follow(elapsed, WIDTH_HALF_LIFE_MS) : found.width
    this.head = { ...found, width, tilt: found.tilt ?? this.heldTilt(last?.tilt ?? 0, elapsed) }
    if (found.tilt !== null) this.untiltedMs = 0
  }
}
