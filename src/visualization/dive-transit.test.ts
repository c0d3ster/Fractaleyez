import { describe, expect, it } from 'vitest'
import { DiveTransit, TRANSIT_IN_SECONDS, TRANSIT_OUT_SECONDS } from './dive-transit'
import type { FixedPointResult } from './fractal-families'

const fixed = { fixedPointX: 0.45, fixedPointY: 4.7 } as FixedPointResult
const c = { re: -2.7, im: 1.3 }
const dt = 1 / 60

const run = (transit: DiveTransit, seconds: number, shown: number): number[] => {
  const radii: number[] = []
  for (let t = 0; t < seconds; t += dt) radii.push(transit.step(dt, 0.006, 4, shown))
  return radii
}

describe('DiveTransit', () => {
  it('pulls out holding the old point, swaps once wide, then dives back to the target', () => {
    const transit = new DiveTransit()
    transit.start(0.006, c, fixed)
    expect(transit.held?.fixed).toBe(fixed)
    const out: number[] = []
    while (transit.held) out.push(transit.step(dt, 0.006, 4, 4))
    expect(out.length * dt).toBeGreaterThanOrEqual(TRANSIT_OUT_SECONDS - dt)
    expect(out.every((r, i) => i === 0 || r >= out[i - 1]!)).toBe(true)
    expect(transit.held).toBeNull()
    const back = run(transit, TRANSIT_IN_SECONDS + 0.05, 4)
    expect(back.every((r, i) => i === 0 || r <= back[i - 1]! * (1 + 1e-9))).toBe(true)
    expect(back.at(-1)).toBeCloseTo(0.006, 6)
    expect(transit.active).toBe(false)
  })

  it('keeps holding until the drawn view is wide enough that the zoom point no longer shows', () => {
    const transit = new DiveTransit()
    transit.start(0.006, c, fixed)
    run(transit, TRANSIT_OUT_SECONDS + 1, 0.3)
    expect(transit.held).not.toBeNull()
    run(transit, dt * 2, 1)
    expect(transit.held).toBeNull()
  })

  it('moves the radius smoothly, with no frame-to-frame jump', () => {
    const transit = new DiveTransit()
    transit.start(0.006, c, fixed)
    const radii = [...run(transit, TRANSIT_OUT_SECONDS + 0.05, 4), ...run(transit, TRANSIT_IN_SECONDS + 0.05, 4)]
    const steps = radii.slice(1).map((r, i) => Math.abs(Math.log(r / radii[i]!)))
    expect(Math.max(...steps)).toBeLessThan(0.15)
  })
})
