import { describe, expect, it } from 'vitest'
import { cAbs, cAdd, cMul, cSub, complex, exponentialFamily, type Complex } from './fractal-families'
import { findChain, ZOOM_TRANSIT_SECONDS, ZoomTransit } from './zoom-transit'

const copies = exponentialFamily.copies!
// Bouquet where the Peacock spiral takes over: the plume point repels strongly, the spiral point barely.
const c = complex(-3, 0.383288)
const plume = copies.polish(c, complex(0.4, -4.5))!
const spiral = copies.polish(c, complex(-1.05, 0.07))!
const f = (z: Complex): Complex => cMul(c, { re: Math.exp(z.re) * Math.cos(z.im), im: Math.exp(z.re) * Math.sin(z.im) })

describe('findChain', () => {
  it('finds a copy of the spiral point on screen in the plume view, and f maps along the chain to the spiral', () => {
    const chain = findChain(copies, c, plume, spiral, 0.002)!
    expect(chain).not.toBeNull()
    expect(cAbs(cSub(chain.points[0]!, plume))).toBeLessThan(0.002)
    chain.points.slice(0, -1).forEach((point, k) => expect(cAbs(cSub(f(point), chain.points[k + 1]!))).toBeLessThan(1e-9))
  })

  it('makes the picture at the copy the spiral point\'s picture, scaled by the chain derivative', () => {
    const chain = findChain(copies, c, plume, spiral, 0.002)!
    const offset = complex(3e-9, -2e-9)
    let z = cAdd(chain.points[0]!, offset)
    for (let k = 1; k < chain.points.length; k++) z = f(z)
    const expected = cAdd(spiral, cMul(chain.derivative, offset))
    expect(cAbs(cSub(z, expected))).toBeLessThan(cAbs(cMul(chain.derivative, offset)) * 1e-3)
  })
})

describe('ZoomTransit', () => {
  const chain = findChain(copies, c, plume, spiral, 0.002)!
  const scale = cAbs(chain.derivative)
  const steps = chain.points.length - 1
  const dt = 1 / 60
  // The old view zooms in at 0.2 (log radius) per second and turns; the new point's live dive zooms at 0.05 per second.
  const start = { radius: 0.003, angle: 0.3, iterOffset: 1.5, radiusRate: -0.2, angleRate: 0.1, iterOffsetRate: 0.4 }
  const live = (t: number) => ({ radius: 0.004 * Math.exp(-0.05 * t), angle: 1 + 0.02 * t, iterOffset: 0.7 + 0.1 * t })

  const run = (transit: ZoomTransit, step = dt): ReturnType<ZoomTransit['step']>[] => {
    const count = Math.ceil(ZOOM_TRANSIT_SECONDS / step - 1e-9)
    return Array.from({ length: count }, (_, i) => transit.step(step, live((i + 1) * step)))
  }

  it('flying in starts on the plume view and ends on the spiral\'s live view, seen at its copy', () => {
    const frames = run(new ZoomTransit({ zoomIn: true, chain, strong: plume, start, weakSwirl: 0 }))
    const [first, last] = [frames[0]!, frames.at(-1)!]
    expect(cAbs(cSub(cAdd(chain.points[0]!, first.centerOffset), plume))).toBeLessThan(1e-5)
    expect(first.radius).toBeCloseTo(0.003, 4)
    expect(last.done).toBe(true)
    expect(cAbs(last.centerOffset)).toBeLessThan(1e-12)
    const end = live(ZOOM_TRANSIT_SECONDS)
    expect(last.radius * scale).toBeCloseTo(end.radius, 6)
    expect(last.iterOffset - steps).toBeCloseTo(end.iterOffset, 6)
  })

  it('flying out starts at the copy matching the spiral view and ends on the plume\'s live view', () => {
    const frames = run(new ZoomTransit({ zoomIn: false, chain, strong: plume, start, weakSwirl: 0 }))
    expect(frames[0]!.radius * scale).toBeCloseTo(0.003, 4)
    expect(frames[0]!.iterOffset).toBeCloseTo(1.5 + steps, 1)
    const last = frames.at(-1)!
    const end = live(ZOOM_TRANSIT_SECONDS)
    expect(last.radius).toBeCloseTo(end.radius, 6)
    expect(cAbs(cSub(cAdd(chain.points[0]!, last.centerOffset), plume))).toBeLessThan(1e-9)
    expect(Math.cos(last.angle - end.angle)).toBeCloseTo(1, 9)
  })

  it('moves at the old view\'s pace at the start and the new one\'s at the end, so there is no pause either side', () => {
    const fine = 1 / 5000
    const frames = run(new ZoomTransit({ zoomIn: true, chain, strong: plume, start, weakSwirl: 0 }), fine)
    const rate = (a: { radius: number }, b: { radius: number }): number => Math.log(b.radius / a.radius) / fine
    expect(rate(frames[0]!, frames[1]!)).toBeCloseTo(start.radiusRate, 1)
    expect(rate(frames.at(-2)!, frames.at(-1)!)).toBeCloseTo(-0.05, 1)
    const zoomSteps = frames.slice(1).map((frame, i) => Math.abs(Math.log(frame.radius / frames[i]!.radius)))
    expect(Math.max(...zoomSteps)).toBeLessThan(0.01)
  })

  it('inside the spiral turns against its swirl, so the picture turns only as fast as the spiral point\'s own dive, and adds no turn at the end', () => {
    const swirl = 50
    const plain = run(new ZoomTransit({ zoomIn: true, chain, strong: plume, start, weakSwirl: 0 }))
    const swirled = run(new ZoomTransit({ zoomIn: true, chain, strong: plume, start, weakSwirl: swirl }))
    const extra = swirled.map((frame, i) => frame.angle - plain[i]!.angle)
    expect(Math.abs(extra.at(-1)!)).toBeLessThan(1e-6)
    // Seen as the spiral, the picture turns by the view's turn minus swirl times the zoom; the fly cancels the zoom's part beyond the
    // live dive's, deep inside the spiral (the last frames), leaving about swirl times the live dive's zoom rate.
    const apparent = (k: number): number => {
      const [a, b] = [swirled[k - 1]!, swirled[k]!]
      return (b.angle - a.angle - swirl * Math.log(b.radius / a.radius)) / dt
    }
    const liveSwirl = -swirl * -0.05
    expect(Math.abs(apparent(swirled.length - 10) - liveSwirl)).toBeLessThan(0.3)
  })
})
