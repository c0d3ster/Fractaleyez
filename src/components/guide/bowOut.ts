import type { ScreenPoint } from '../../input/logoDragGeometry'
import type { EyePose, EyeSpot } from '../../loader'
import { share, smooth } from '../../loader/hand-off-look'
import type { Point, Size } from './placement'

// The end of the tour, as a function of time and free of the DOM so it can be tested. The eye says its last line, closes to a flat line on
// its way to the logo, and the line shrinks into it.

export const SAY_MS = 3000
export const DRIFT_MS = 900
export const SHRINK_MS = 300
/** With reduced motion the eye and its bubble fade where they are. As long as the bubble's fade (EyeGuide.css). */
export const FADE_MS = 400

/** The middle of the logo's outline (fractions of the visual, which fills the window), or of the screen when there is no logo on it. In px. */
export const bowOutTarget = (outline: readonly ScreenPoint[] | null, { width, height }: Size): Point => {
  if (!outline || outline.length === 0) return { x: width / 2, y: height / 2 }
  const xs = outline.map(({ x }) => x)
  const ys = outline.map(({ y }) => y)
  return {
    x: ((Math.min(...xs) + Math.max(...xs)) / 2) * width,
    y: ((Math.min(...ys) + Math.max(...ys)) / 2) * height,
  }
}

/**
 * Follows the logo while it moves. One that is gone for a moment (the saved preset loads its image) is still where it last was, and one that
 * only comes in on the way is not turned to, so the eye never jumps.
 */
export const followTarget = (readOutline: () => readonly ScreenPoint[] | null, readScreen: () => Size): (() => Point) => {
  let last = readOutline()
  const hasLogo = last !== null
  return () => {
    if (hasLogo) last = readOutline() ?? last
    return bowOutTarget(last, readScreen())
  }
}

/** How the eye is drawn `elapsed` ms after it began to leave its place (`spot`). */
export const bowOutPose = (elapsed: number, spot: EyeSpot, target: Point): EyePose => {
  const travel = smooth(share(elapsed, 0, DRIFT_MS))
  return {
    x: (target.x - spot.x) * travel,
    y: (target.y - spot.y) * travel,
    scale: 1 - smooth(share(elapsed, DRIFT_MS, DRIFT_MS + SHRINK_MS)),
    tiltDeg: 0,
    opacity: 1,
  }
}
