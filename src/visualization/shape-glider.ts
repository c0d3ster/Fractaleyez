// No transition takes longer than this: a long jump at low Speed speeds up to meet the cap.
export const SHAPE_MAX_TRANSITION_SECONDS = 15
export const SHAPE_EASE_SECONDS = 0.4
const SHAPE_EASE_MAX_JUMP_FRACTION = 0.35
export const SHAPE_VELOCITY_HALF_LIFE_SECONDS = 0.1
// A paced glide moves in steps no longer than this, so a slow stretch is never jumped over in one long frame.
const PACED_STEP_SECONDS = 1 / 120

// Moves a scalar toward a target at a steady rate (in units per second) with eased ends, finishing any
// jump within SHAPE_MAX_TRANSITION_SECONDS by speeding up when the base rate would be too slow. Used for
// the position along the Julia tour and for the distance travelled in a manual 2D glide.
export class ShapeGlider {
  position = 0
  private velocity = 0
  private lastTarget = 0
  private jumpDistance = 0
  private capRate = 0

  reset(position: number): void {
    this.position = position
    this.lastTarget = position
    this.velocity = 0
    this.jumpDistance = 0
    this.capRate = 0
  }

  // Makes the next step treat its target as new, so the jump distance and cap are measured from here.
  retarget(): void {
    this.lastTarget = Number.POSITIVE_INFINITY
  }

  // `pace` gives how fast the glide may move at a position (1 is normal), for stretches that should play out slower. It scales the
  // movement itself rather than the smoothed velocity, so the glide cannot carry momentum into a slow stretch and overshoot it.
  step(target: number, baseRate: number, dt: number, pace: (position: number) => number = () => 1): number {
    // When the target moves, remember how fast we'd need to go to finish within the cap; the glide runs at
    // whichever is faster, the Speed-based rate or that cap rate.
    if (Math.abs(target - this.lastTarget) > 1e-6) {
      this.jumpDistance = Math.abs(target - this.position)
      this.capRate = this.jumpDistance / SHAPE_MAX_TRANSITION_SECONDS
      this.lastTarget = target
    }
    const rate = Math.max(baseRate, this.capRate)
    const remaining = target - this.position
    // The ease-out zone is a time's worth of travel, but never more than a third of the jump, so short
    // hops at high Speed stay snappy instead of being dominated by the ease.
    const easeDistance = Math.max(1e-6, Math.min(rate * SHAPE_EASE_SECONDS, SHAPE_EASE_MAX_JUMP_FRACTION * this.jumpDistance))
    const desiredVelocity = Math.sign(remaining) * rate * Math.min(1, Math.abs(remaining) / easeDistance)
    this.velocity += (desiredVelocity - this.velocity) * (1 - Math.pow(0.5, dt / SHAPE_VELOCITY_HALF_LIFE_SECONDS))
    const steps = Math.max(1, Math.ceil(dt / PACED_STEP_SECONDS))
    for (let i = 0; i < steps; i++) this.position += this.velocity * pace(this.position) * (dt / steps)
    // Land on the target instead of overshooting it (the smoothed velocity can carry a little momentum).
    if (Math.sign(target - this.position) !== Math.sign(remaining) || Math.abs(remaining) < 0.002) {
      this.position = target
      this.velocity = 0
    }
    return this.position
  }
}
