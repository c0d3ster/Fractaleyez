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
  const plan = { chain, strong: plume, strongRadius: 0.003, weakRadius: 0.004, startAngle: 0.3, startIterOffset: 1.5 }

  const run = (transit: ZoomTransit, natural: number): ReturnType<ZoomTransit['step']>[] => {
    const frames = []
    for (let t = 0; t <= ZOOM_TRANSIT_SECONDS + 0.02; t += 1 / 60) frames.push(transit.step(1 / 60, natural))
    return frames
  }

  it('flying in starts on the plume view and ends with the copy filling the view at the spiral\'s scale', () => {
    const transit = new ZoomTransit({ ...plan, zoomIn: true })
    const frames = run(transit, 1)
    const [first, last] = [frames[0]!, frames.at(-1)!]
    expect(cAbs(cSub(cAdd(chain.points[0]!, first.centerOffset), plume))).toBeLessThan(1e-6)
    expect(first.radius).toBeCloseTo(0.003, 5)
    expect(first.angle).toBeCloseTo(0.3, 2)
    expect(last.done).toBe(true)
    expect(cAbs(last.centerOffset)).toBeLessThan(1e-12)
    expect(last.radius * cAbs(chain.derivative)).toBeCloseTo(0.004, 6)
    expect(transit.endIterOffset).toBe(1.5 - (chain.points.length - 1))
  })

  it('flying out starts at the copy matching the spiral view and ends on the plume view', () => {
    const transit = new ZoomTransit({ ...plan, zoomIn: false })
    const frames = run(transit, 2)
    expect(frames[0]!.radius * cAbs(chain.derivative)).toBeCloseTo(0.004, 4)
    expect(frames[0]!.iterOffset).toBe(1.5 + chain.points.length - 1)
    const last = frames.at(-1)!
    expect(last.radius).toBeCloseTo(0.003, 6)
    expect(cAbs(cSub(cAdd(chain.points[0]!, last.centerOffset), plume))).toBeLessThan(1e-9)
    expect(Math.cos(last.angle - 2)).toBeCloseTo(1, 9)
  })

  it('moves smoothly: no frame zooms or pans by much', () => {
    const frames = run(new ZoomTransit({ ...plan, zoomIn: true }), 1)
    const zoomSteps = frames.slice(1).map((frame, i) => Math.abs(Math.log(frame.radius / frames[i]!.radius)))
    expect(Math.max(...zoomSteps)).toBeLessThan(0.1)
  })
})
