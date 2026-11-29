import { cAbs, cArg, cMul, cSub, complex, type Complex, type FamilyCopies } from './fractal-families'
import { CHAIN_MAX } from './shaders/julia-fragment.glsl'

// When the zoom point jumps between two far fixed points (Bouquet near 89.5%, where the Peacock spiral takes over), the view flies
// between them instead of cutting. Near a strongly repelling point there are tiny copies of the other one: preimages that its inverse
// pulls in, each 1/|lambda| closer. The picture around a copy is the other point's picture, scaled and turned by the chain's
// derivative D and n escape steps further in. So going toward the weaker point, the view zooms into the copy already on screen and
// swaps to the point itself once the copy fills the view; going back, it swaps to the copy first and zooms out. The shader draws the
// copy through the chain (familyPerturb), so the zoom keeps full precision however small the copy is.

// How long the fly takes.
export const ZOOM_TRANSIT_SECONDS = 3.2
// The weaker point's spiral fills about this radius around it (in its own coordinates); the fly cancels the swirl inside it.
export const SWIRL_REGION = 0.3
// How sharply the swirl cancelling switches on at the region's edge (per e-fold of zoom).
const SWIRL_EDGE = 1.5
// The copy flown into must sit within this fraction of the view's radius from the center, so it is on screen.
export const CHAIN_ON_SCREEN = 0.5

export type Chain = {
  /** points[0] is the copy, points[n] the weaker point; f(points[k]) = points[k + 1]. */
  points: Complex[]
  /** The derivative of f^n at the copy: the picture there is the weaker point's, divided by |D| and turned by -arg D. */
  derivative: Complex
}

/** The shortest chain whose copy of `weak` lands within `onScreen` of `strong`, or null if none does within CHAIN_MAX steps. */
export const findChain = (copies: FamilyCopies, c: Complex, strong: Complex, weak: Complex, onScreen: number): Chain | null => {
  const points = [weak]
  for (let n = 1; n <= CHAIN_MAX; n++) {
    const copy = copies.inverseNear(points[0]!, c, strong)
    points.unshift(copy)
    if (cAbs(cSub(copy, strong)) < onScreen) {
      const derivative = points.slice(0, -1).reduce((product, point) => cMul(product, copies.derivative(point, c)), complex(1))
      return { points, derivative }
    }
  }
  return null
}

export type ZoomTransitPlan = {
  /** True flying toward the weaker point (into its copy), false flying back out to the stronger one. */
  zoomIn: boolean
  chain: Chain
  /** The stronger point. */
  strong: Complex
  /** The old view at the start, on its own screen: radius, angle and palette offset, and how fast each was changing per second. */
  start: ViewMotion
  /**
   * The weaker point's swirl: arg(lambda) / ln|lambda|, how far its picture appears to turn per e-fold of zoom. Near a barely repelling
   * point (Peacock) that is tens of radians, so a fast zoom there whips the spiral round faster than the frame rate shows. Inside its
   * region the fly turns the view against it, as Lock Layout does, leaving only the swirl the point's own dive has.
   */
  weakSwirl: number
}

/** A view of one zoom point on its own screen. */
export type View = { radius: number; angle: number; iterOffset: number }
export type ViewMotion = View & { radiusRate: number; angleRate: number; iterOffsetRate: number }

export type ZoomTransitFrame = {
  /** The view's center minus the copy, kept as a difference so it stays exact. */
  centerOffset: Complex
  radius: number
  angle: number
  /** How much of the stronger point's Koenigs series to keep: all of it in its own view, none at the copy. */
  seriesWeight: number
  iterOffset: number
  done: boolean
}

const smooth = (k: number): number => k * k * (3 - 2 * k)
const softplus = (x: number): number => (x > 30 ? x : Math.log1p(Math.exp(SWIRL_EDGE * x)) / SWIRL_EDGE)
const angleBetween = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from))

/**
 * Flies from the old view to the new point's view, both kept moving: the old one carries on at the pace it had, the new one is the
 * new point's own dive running live underneath. The fly blends from one to the other with a weight that starts and ends at rest, so
 * at either end it moves exactly like the view it hands over to, with no pause.
 */
export class ZoomTransit {
  private elapsed = 0
  private readonly steps: number
  private readonly turn: number
  private readonly scale: number

  constructor(readonly plan: ZoomTransitPlan) {
    this.steps = plan.chain.points.length - 1
    this.turn = cArg(plan.chain.derivative)
    this.scale = cAbs(plan.chain.derivative)
  }

  // A view of the weaker point seen at its copy: |D| times smaller, turned back by arg D, n escape steps further in.
  private asCopy(view: View): View {
    return { radius: view.radius / this.scale, angle: view.angle - this.turn, iterOffset: view.iterOffset + this.steps }
  }

  /**
   * This frame of the fly. `live` is the new point's own view right now (its dive keeps running during the fly), on its own screen.
   */
  step(dt: number, live: View): ZoomTransitFrame {
    this.elapsed += dt
    const { zoomIn, chain, strong, start } = this.plan
    const t = this.elapsed
    const carried = {
      radius: start.radius * Math.exp(start.radiusRate * t),
      angle: start.angle + start.angleRate * t,
      iterOffset: start.iterOffset + start.iterOffsetRate * t,
    }
    // Both ends in the same coordinates: the stronger point's screen, where the weaker point shows as its copy.
    const from = zoomIn ? carried : this.asCopy(carried)
    const to = zoomIn ? this.asCopy(live) : live
    const strongRadius = zoomIn ? from.radius : to.radius
    const weight = smooth(Math.min(1, t / ZOOM_TRANSIT_SECONDS))
    const radius = Math.exp(Math.log(from.radius) + (Math.log(to.radius) - Math.log(from.radius)) * weight)
    // 0 is the stronger point's own view, 1 the copy filling the view; the copy's place on screen moves straight to the center.
    const depth = zoomIn ? weight : 1 - weight
    const toStrong = cSub(strong, chain.points[0]!)
    const along = (radius / strongRadius) * (1 - depth)
    // How many e-folds bigger the view is than the weaker point's own view, in its coordinates (0 where the fly hands over to or from
    // it); inside the swirl region the view turns by the swirl per e-fold, so the spiral holds still apart from its own dive's swirl.
    const weakRadius = zoomIn ? live.radius : carried.radius
    const beyond = Math.log((radius * this.scale) / weakRadius)
    const region = Math.log(SWIRL_REGION / weakRadius)
    const swirlTurn = this.plan.weakSwirl * (softplus(region) - softplus(region - beyond))
    return {
      centerOffset: complex(toStrong.re * along, toStrong.im * along),
      radius,
      angle: from.angle + angleBetween(from.angle, to.angle) * weight + swirlTurn,
      seriesWeight: 1 - depth,
      iterOffset: from.iterOffset + (to.iterOffset - from.iterOffset) * weight,
      done: t >= ZOOM_TRANSIT_SECONDS - 1e-9,
    }
  }
}
