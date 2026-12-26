import { shortestTurn } from '../../config/heading'
import type { Bounds } from '../../utils/opaqueBounds'
import type { ScreenHead } from './people-follow'

// The Third eye (docs/prd/people-effects.md): where the logo goes on the followed person's forehead, and the blend between that and its
// stored place. Pure, so it can be tested without a renderer. The logo layer draws what this gives and never writes it to the config.

/** Where and how large the logo is drawn. */
export type LogoPlace = {
  /** The middle of the image's frame, as shares of the view's width and height from the top left. */
  x: number
  y: number
  /** The height of the image's frame, as a share of the view's. */
  height: number
  /** Its turn in the screen plane, in radians clockwise, on top of whatever turn the logo has itself. */
  tilt: number
}

/** What the logo layer is given while the Third eye shows: the head on the screen, how far the logo is on it, and the screen's shape. */
export type ThirdEye = {
  head: Pick<ScreenHead, 'x' | 'y' | 'width' | 'tilt'>
  /** 0 at the stored place, 1 on the forehead. */
  amount: number
  /** The same for the position alone, which a drag takes at once while the size and the tilt ease back (EyeDrop). */
  placeAmount: number
  /** The screen's width over its height. */
  aspect: number
}

// The longer side of what shows of the logo, in head widths. First guesses, tuned on the drawn outline only.
export const EYE_SPAN = 0.4
// How far the forehead is above the middle of the head, in head widths, along the head's own up.
export const EYE_RAISE = 0.28

/**
 * The logo on the forehead of `head`: what shows of the image (its opaque `bounds`, shares of the frame with y down) is centered there,
 * its longer side `EYE_SPAN` head widths, turned with the head. `imageAspect` is the image frame's width over its height.
 */
export const eyePlace = ({ head, aspect }: Pick<ThirdEye, 'head' | 'aspect'>, imageAspect: number, bounds: Bounds): LogoPlace => {
  const shownWidth = Math.max(0, bounds.right - bounds.left) * imageAspect
  const shownHeight = Math.max(0, bounds.bottom - bounds.top)
  const longer = Math.max(shownWidth, shownHeight)
  const height = longer > 0 ? EYE_SPAN * head.width / longer : 0
  const sin = Math.sin(head.tilt)
  const cos = Math.cos(head.tilt)
  // From the frame's middle to the middle of what shows, in screen heights (y down), then turned clockwise with the head.
  const offX = ((bounds.left + bounds.right) / 2 - 0.5) * imageAspect * height
  const offY = ((bounds.top + bounds.bottom) / 2 - 0.5) * height
  const raise = EYE_RAISE * head.width
  // Up along the head is (sin, -cos) on a screen whose y runs down.
  const x = raise * sin - (offX * cos - offY * sin)
  const y = -raise * cos - (offX * sin + offY * cos)
  return { x: head.x + x / Math.max(aspect, Number.EPSILON), y: head.y + y, height, tilt: head.tilt }
}

const mix = (from: number, to: number, amount: number): number => from + (to - from) * amount

/** The logo `amount` of the way from its stored place to the forehead, its position `placeAmount` of the way. */
export const blendPlace = (stored: LogoPlace, eye: LogoPlace, amount: number, placeAmount = amount): LogoPlace => ({
  x: mix(stored.x, eye.x, placeAmount),
  y: mix(stored.y, eye.y, placeAmount),
  height: mix(stored.height, eye.height, amount),
  tilt: mix(stored.tilt, eye.tilt, amount),
})

// Below this share of its own turn the logo shows next to none of it, so which way round it goes can be picked again unseen.
const TURN_GONE = 0.001

/**
 * One of the logo's own turns as the Third eye holds it upright: the eye shows only a share of it. That share is of the short way from
 * upright (350 degrees is 10 the other way), and the way picked is kept while the eye is in, so an angle that wraps does not jump.
 */
export class EyeTurn {
  private held: number | null = null

  /** The turn to draw for `angle` (radians). `own` is the share that shows, or null with the eye away: then `angle` as it is. */
  show = (angle: number, own: number | null): number => {
    if (own === null) {
      this.held = null
      return angle
    }
    this.held = this.held === null || own < TURN_GONE ? shortestTurn(0, angle) : this.held + shortestTurn(this.held, angle)
    return this.held * own
  }

  /** Goes the same way round as `other`, for a turn that starts from that one's angle. Without one the way is picked afresh. */
  follow = (other?: EyeTurn): void => {
    this.held = other?.held ?? null
  }
}
