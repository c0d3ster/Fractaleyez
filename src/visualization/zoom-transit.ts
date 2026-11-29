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
  /** The stronger point, and its view radius at the start (in) or end (out). */
  strong: Complex
  strongRadius: number
  /** The weaker point's view radius at the end (in) or start (out). */
  weakRadius: number
  /** The view's angle at the start, on the screen it starts from. */
  startAngle: number
  /** The palette's iteration offset at the start. */
  startIterOffset: number
}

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
const angleBetween = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from))

export class ZoomTransit {
  private elapsed = 0
  // Copy coordinates count n more escape steps than the weaker point's own, so while drawing the copy the palette offset is that much
  // higher, and the stronger view (drawn the same way at its end) keeps it.
  readonly iterOffset: number
  // The view's angle at the start, in the copy's terms when flying out (the weaker view turned back by arg D).
  private readonly fromAngle: number
  private readonly copyRadius: number

  constructor(readonly plan: ZoomTransitPlan) {
    const { chain, zoomIn, startAngle, startIterOffset, weakRadius } = plan
    const steps = chain.points.length - 1
    this.iterOffset = zoomIn ? startIterOffset : startIterOffset + steps
    this.fromAngle = zoomIn ? startAngle : startAngle - cArg(chain.derivative)
    this.copyRadius = weakRadius / cAbs(chain.derivative)
  }

  /** The palette offset to keep once the weaker point is drawn directly: n steps fewer than the copy's (flying in only). */
  get endIterOffset(): number {
    return this.plan.zoomIn ? this.iterOffset - (this.plan.chain.points.length - 1) : this.iterOffset
  }

  /**
   * This frame of the fly. `naturalAngle` is the angle the view would have at the end, on its own screen (the weaker point's when
   * flying in, the stronger's when flying out), so the view turns into it on the way instead of turning after.
   */
  step(dt: number, naturalAngle: number): ZoomTransitFrame {
    this.elapsed += dt
    const { zoomIn, chain, strong, strongRadius } = this.plan
    const eased = smooth(Math.min(1, this.elapsed / ZOOM_TRANSIT_SECONDS))
    // 0 is the stronger point's own view, 1 the copy filling the view.
    const depth = zoomIn ? eased : 1 - eased
    const radius = Math.exp(Math.log(strongRadius) + (Math.log(this.copyRadius) - Math.log(strongRadius)) * depth)
    // The copy's place on screen moves straight to the center as the view zooms in on it.
    const toStrong = cSub(strong, chain.points[0]!)
    const along = (radius / strongRadius) * (1 - depth)
    const endAngle = zoomIn ? naturalAngle - cArg(chain.derivative) : naturalAngle
    return {
      centerOffset: complex(toStrong.re * along, toStrong.im * along),
      radius,
      angle: this.fromAngle + angleBetween(this.fromAngle, endAngle) * eased,
      seriesWeight: 1 - depth,
      iterOffset: this.iterOffset,
      done: this.elapsed >= ZOOM_TRANSIT_SECONDS,
    }
  }
}
