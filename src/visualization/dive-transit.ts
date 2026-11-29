import type { Complex, FixedPointResult } from './fractal-families'

// When the zoom point jumps to a far one (Bouquet near 89.5%, where it takes the Peacock spiral), cutting straight there
// looked like a glitch. Instead the view pulls out to the whole set holding the old point and shape, swaps points once
// the view is wide enough that the zoom point no longer shows, then dives into the new one.

// Seconds to pull out, and to dive back in.
export const TRANSIT_OUT_SECONDS = 1.1
export const TRANSIT_IN_SECONDS = 1.7
// The shader shows plain whole-set coordinates from about this radius (WIDE_END in julia-fragment.glsl.ts), so the swap
// waits for it.
export const TRANSIT_RELEASE_RADIUS = 0.85

type Phase = 'idle' | 'out' | 'in'
type Held = { c: Complex; fixed: FixedPointResult }

// Ease in and out, so the pull-out and the dive start and stop gently.
const smooth = (k: number): number => k * k * (3 - 2 * k)
const logLerp = (from: number, to: number, k: number): number => Math.exp(Math.log(from) + (Math.log(to) - Math.log(from)) * k)

export class DiveTransit {
  private phase: Phase = 'idle'
  private elapsed = 0
  private fromRadius = 1
  private heldValue: Held | null = null

  /** True from the jump until the dive back in is done. */
  get active(): boolean {
    return this.phase !== 'idle'
  }

  /** The old zoom point and shape, kept while the view pulls out; null once they may change. */
  get held(): Held | null {
    return this.heldValue
  }

  /** A jump may start a transit unless one is already pulling out (one diving in restarts from where it is). */
  canStart(): boolean {
    return this.phase !== 'out'
  }

  start(viewRadius: number, c: Complex, fixed: FixedPointResult): void {
    this.phase = 'out'
    this.elapsed = 0
    this.fromRadius = viewRadius
    this.heldValue = { c, fixed }
  }

  reset(): void {
    this.phase = 'idle'
    this.heldValue = null
  }

  /**
   * The view radius for this frame. `target` is where Scale wants the view, `peak` the whole-set radius it pulls out to,
   * `shownRadius` the radius the shader drew last frame (the swap waits until it is wide).
   */
  step(dt: number, target: number, peak: number, shownRadius: number): number {
    this.elapsed += dt
    if (this.phase === 'out') {
      const k = Math.min(1, this.elapsed / TRANSIT_OUT_SECONDS)
      if (k >= 1 && shownRadius >= TRANSIT_RELEASE_RADIUS) {
        this.phase = 'in'
        this.elapsed = 0
        this.heldValue = null
      }
      return logLerp(this.fromRadius, peak, smooth(k))
    }
    if (this.phase === 'in') {
      const k = Math.min(1, this.elapsed / TRANSIT_IN_SECONDS)
      if (k >= 1) this.phase = 'idle'
      return logLerp(peak, target, smooth(k))
    }
    return target
  }
}
