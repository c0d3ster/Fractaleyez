import { HeadTracker } from '../person-mask'
import type { PersonShape } from '../person-mask'
import { stepOpacity } from './fade'
import { Crop, drawnAspect, FULL_CROP, toScreen } from './video-crop'

/** The picture the people were found in: PeopleView's side of it. */
export type FollowFrame = {
  people: readonly PersonShape[]
  /** The picture is drawn mirrored (the camera's), so left and right swap on the screen. */
  isMirrored: boolean
  /** What the picture is from: the clip's element, or null for the camera. Another one starts the tracking over. */
  source: object | null
  /** When that picture came. The same time again is the same mask. */
  arrivedAt: number
  /** The part of the picture that is on the screen. */
  crop: Crop
}

/** Which Follow effects have something to act on (usesThirdEye, usesTunnel and usesLean in plan.ts). */
export type FollowSettings = { thirdEye: boolean; tunnel: boolean; lean: boolean }

export type FollowScreen = {
  /** The screen's width over its height. */
  aspect: number
  /** How long an effect takes to come in or go out. */
  crossfadeMs: number
}

/** The head as it lies on the screen. The Third eye reads it. */
export type ScreenHead = {
  /** Its middle, as shares of the screen's width and height from the top left. */
  x: number
  y: number
  /** How wide it is, in screen heights. */
  width: number
  /** How far the head is off the chest, in radians clockwise as seen. */
  tilt: number
  /** How much it counts, from 0 with nobody there to 1. */
  presence: number
}

export type Follow = {
  /** Where the far end of the Orbit tunnel and the fractal's center go, from the middle of the screen: -1 to 1 across and up. 0 with Tunnel off or nobody there. */
  tunnel: { x: number; y: number }
  /** How far Orbit and the fractal tilt, in radians clockwise. 0 with Lean off or nobody there. */
  lean: number
  /** How far the logo is on the forehead: 0 at its stored place (the Third eye off, or nobody there), 1 on the head. */
  eye: number
  /** The head that is followed, or null with nothing following or nobody found yet. */
  head: ScreenHead | null
}

const NOTHING: Follow = { tunnel: { x: 0, y: 0 }, lean: 0, eye: 0, head: null }
/** `value` as far as an effect is in. Exactly 0 while it is out (never -0), which is what tells the layers there is nothing to do. */
const scaled = (value: number, amount: number): number => (amount === 0 ? 0 : value * amount)
// Below this a fading head no longer shows, so it is let go and everything is exactly as with the effects off.
const GONE = 0.001

/**
 * Follows the head of the largest person for the Follow effects (docs/prd/people-effects.md), the Third eye, Tunnel and Lean: steps the tracker once per new mask, eases
 * it once per drawn frame, and turns the head into what each effect needs on the screen. Each effect comes in and goes out over the
 * crossfade time, and with nobody in frame, or the effect off, what it gave eases back to nothing. With every effect off and faded out no
 * tracker runs.
 */
export class PeopleFollow {
  private tracker: HeadTracker | null = null
  private source: object | null | undefined
  private arrivedAt: number | null = null
  private isMirrored = false
  private crop = FULL_CROP
  private tunnel = 0
  private lean = 0
  private eye = 0

  /** Once per drawn frame. `frame` is null while there is no mask: Video is off, or the model is not there yet. */
  step = (deltaMs: number, settings: FollowSettings, frame: FollowFrame | null, { aspect, crossfadeMs }: FollowScreen): Follow => {
    this.tunnel = stepOpacity(this.tunnel, settings.tunnel ? 1 : 0, deltaMs, crossfadeMs)
    this.lean = stepOpacity(this.lean, settings.lean ? 1 : 0, deltaMs, crossfadeMs)
    this.eye = stepOpacity(this.eye, settings.thirdEye ? 1 : 0, deltaMs, crossfadeMs)
    const isWanted = settings.thirdEye || settings.tunnel || settings.lean
    if (!isWanted && this.tunnel === 0 && this.lean === 0 && this.eye === 0) {
      this.tracker = null
      this.source = undefined
      return NOTHING
    }
    this.tracker ??= new HeadTracker()
    if (!frame || !isWanted) this.forget()
    else this.look(frame, aspect)
    const { head, presence, calm, lean } = this.tracker.ease(deltaMs)
    if (!head || !calm || presence < GONE) return NOTHING
    const side = this.isMirrored ? -1 : 1
    const { x, y } = toScreen(head, this.crop, this.isMirrored)
    const far = toScreen(calm, this.crop, this.isMirrored)
    return {
      tunnel: { x: scaled(2 * far.x - 1, presence * this.tunnel), y: scaled(1 - 2 * far.y, presence * this.tunnel) },
      lean: scaled(side * lean, presence * this.lean),
      eye: scaled(presence, this.eye),
      head: { x, y, width: head.width / this.crop.height, tilt: side * head.tilt, presence },
    }
  }

  private look = ({ people, isMirrored, source, arrivedAt, crop }: FollowFrame, aspect: number): void => {
    // Another clip, or the camera after one: its people are not these, so nobody is followed over.
    if (source !== this.source) this.tracker?.reset()
    // A head still on show was placed in the old picture's way round: turned over, it does not jump across the screen.
    if (isMirrored !== this.isMirrored) this.tracker?.mirror()
    if (source !== this.source || arrivedAt !== this.arrivedAt) this.tracker?.step(people, drawnAspect(aspect, crop), arrivedAt)
    this.source = source
    this.arrivedAt = arrivedAt
    this.isMirrored = isMirrored
    this.crop = crop
  }

  /** No picture to look at: whoever was followed is let go, so the next picture starts over, and what is drawn eases back. */
  private forget = (): void => {
    if (this.source === undefined) return
    this.tracker?.reset()
    this.source = undefined
    this.arrivedAt = null
  }
}
