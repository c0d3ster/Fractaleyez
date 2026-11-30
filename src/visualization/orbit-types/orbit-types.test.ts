import { afterEach, describe, expect, it, vi } from 'vitest'

import { orbitConfig } from '../../config/orbit.config'
import {
  armCount,
  armPitch,
  FIBONACCI,
  GOLDEN_ANGLE,
  getOrbitType,
  goldenType,
  hopalongType,
  ORBIT_KNOBS,
  ORBIT_TYPES,
  orbitKnobText,
  PHI,
  seedAngle,
  wrapTurn,
  type OrbitParams,
  type OrbitType,
} from '.'

const DEFAULTS: OrbitParams = { a: 5, b: 0.5, c: 5.5, d: 0.5, e: 0 }

const collect = (type: OrbitType, params: OrbitParams, layers: number, perLayer: number): { s: number; i: number; x: number; y: number }[] => {
  const points: { s: number; i: number; x: number; y: number }[] = []
  type.generate(params, layers, perLayer, (s, i, x, y) => points.push({ s, i, x, y }))
  return points
}

/** The loop generateOrbit ran before the types existed, kept here to show Hopalong still draws the same orbit. */
const originalHopalong = ({ a, b, c, d, e }: OrbitParams, layers: number, perLayer: number): number[] => {
  const out: number[] = []
  let x = 0; let y = 0; let z = 0; let x1 = 0
  for (let s = 0; s < layers; s++) {
    x = s * 0.005 * (1 - Math.random())
    y = s * 0.005 * (1 - Math.random())
    for (let i = 0; i < perLayer; i++) {
      z = (d + Math.sqrt(Math.sqrt(Math.abs(b * x - c))))
      if (x > 0) x1 = y - z
      else if (x === 0) x1 = y
      else x1 = y + z
      y = a - x
      x = x1 + e
      out.push(x, y)
    }
  }
  return out
}

/** A repeatable Math.random, so two runs that draw the same numbers can be compared. */
const seededRandom = (): (() => number) => {
  let state = 1
  return () => {
    state = (state * 16807) % 2147483647
    return state / 2147483647
  }
}

describe('orbit types', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('keeps the Type setting in step with the list', () => {
    expect(orbitConfig.KIND_MAX).toBe(ORBIT_TYPES.length - 1)
    expect(new Set(ORBIT_TYPES.map((type) => type.key)).size).toBe(ORBIT_TYPES.length)
    expect(ORBIT_TYPES[0]).toBe(hopalongType)
  })

  it('reads an unknown stored index as Hopalong', () => {
    expect(getOrbitType(99)).toBe(hopalongType)
    expect(getOrbitType(-1)).toBe(hopalongType)
    expect(getOrbitType(1)).toBe(goldenType)
  })

  it('writes every particle of every layer once', () => {
    ORBIT_TYPES.forEach((type) => {
      const points = collect(type, DEFAULTS, 3, 200)
      expect(points).toHaveLength(600)
      expect(new Set(points.map(({ s, i }) => `${s}:${i}`)).size).toBe(600)
      points.forEach(({ x, y }) => {
        expect(Number.isFinite(x)).toBe(true)
        expect(Number.isFinite(y)).toBe(true)
      })
    })
  })

  it('stays finite at the ends of every knob', () => {
    const ends: (keyof OrbitParams)[] = ['a', 'b', 'c', 'd', 'e']
    const ranges: Record<keyof OrbitParams, [number, number]> = {
      a: [orbitConfig.A_MIN, orbitConfig.A_MAX],
      b: [orbitConfig.B_MIN, orbitConfig.B_MAX],
      c: [orbitConfig.C_MIN, orbitConfig.C_MAX],
      d: [orbitConfig.D_MIN, orbitConfig.D_MAX],
      e: [orbitConfig.E_MIN, orbitConfig.E_MAX],
    }
    ORBIT_TYPES.forEach((type) => {
      ends.forEach((knob) => {
        ranges[knob].forEach((value) => {
          collect(type, { ...DEFAULTS, [knob]: value }, 2, 500).forEach(({ x, y }) => {
            expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true)
          })
        })
      })
    })
  })
})

describe('Hopalong', () => {
  it('draws the same orbit as before the types', () => {
    vi.spyOn(Math, 'random').mockImplementation(seededRandom())
    const before = originalHopalong(DEFAULTS, 3, 500)
    vi.spyOn(Math, 'random').mockImplementation(seededRandom())
    const after = collect(hopalongType, DEFAULTS, 3, 500).flatMap(({ x, y }) => [x, y])
    expect(after).toEqual(before)
  })

  it('keeps the default knob names', () => {
    expect(hopalongType.knobs).toEqual({})
    expect(orbitKnobText(hopalongType, 'a', { name: 'Radius', description: 'size' }).name).toBe('Radius')
  })
})

describe('Golden', () => {
  /** Sharp (no scatter), smooth arms, one layer: the bare geometry. */
  const SHARP: OrbitParams = { ...DEFAULTS, c: 10, e: 0 }
  const polar = ({ x, y }: { x: number; y: number }): { r: number; theta: number } => ({ r: Math.hypot(x, y), theta: Math.atan2(y, x) })

  it('turns exactly the golden angle at the middle of Angle', () => {
    expect(seedAngle(0.5)).toBe(GOLDEN_ANGLE)
    expect(GOLDEN_ANGLE * (180 / Math.PI)).toBeCloseTo(137.508, 3)
    expect(seedAngle(0.6)).toBeGreaterThan(GOLDEN_ANGLE)
    expect(seedAngle(0.4)).toBeLessThan(GOLDEN_ANGLE)
    // Easing out: the first step off the middle moves the angle far less than the same step near the end.
    expect(seedAngle(0.51) - seedAngle(0.5)).toBeLessThan((seedAngle(1) - seedAngle(0.99)) / 10)
  })

  it('steps Arms through the Fibonacci numbers', () => {
    expect(FIBONACCI.map((_, index) => armCount(index + 1))).toEqual([1, 2, 3, 5, 8, 13, 21, 34, 55, 89])
    expect(armCount(5)).toBe(8)
    expect(armCount(0)).toBe(1)
    expect(armCount(42)).toBe(89)
  })

  it.each([3, 5, 8, 13, 21])('draws %i arms that are golden spirals at the golden angle, growing by φ every quarter turn', (arms) => {
    const a = FIBONACCI.indexOf(arms as (typeof FIBONACCI)[number]) + 1
    const points = collect(goldenType, { ...SHARP, a }, 1, arms * 200)
    // Particles `arms` apart are neighbours on one arm (arm 0 here).
    for (let k = 0; k < 150; k += 10) {
      const inner = polar(points[(k + 1) * arms]!)
      const outer = polar(points[k * arms]!)
      const growth = Math.log(outer.r / inner.r)
      const turn = Math.abs(wrapTurn(inner.theta - outer.theta))
      expect(growth / turn).toBeCloseTo(Math.log(PHI) / (Math.PI / 2), 6)
    }
  })

  it('lays a scaled copy exactly over itself once turned by the depth twist', () => {
    const params = { ...SHARP, b: 0.62 }
    const points = collect(goldenType, params, 1, 8 * 200)
    const pitch = armPitch(params)
    // Two points on arm 0: scaling the outer one down to the inner one's radius and turning it by the twist lands on the inner one.
    const outer = polar(points[8 * 10]!)
    const inner = polar(points[8 * 90]!)
    const scale = inner.r / outer.r
    const turned = outer.theta + pitch * Math.log(scale)
    expect(Math.abs(wrapTurn(turned - inner.theta))).toBeLessThan(1e-9)
  })

  it('curls the arms the other way when Angle crosses where they run straight', () => {
    const turnPerStep = (b: number): number => wrapTurn(8 * seedAngle(b))
    expect(Math.sign(turnPerStep(0.5))).not.toBe(Math.sign(turnPerStep(0)))
  })

  it('sets each color layer a share of the gap between arms further round', () => {
    const points = collect(goldenType, SHARP, 4, 800)
    const first = polar(points.find(({ s, i }) => s === 0 && i === 0)!)
    const second = polar(points.find(({ s, i }) => s === 1 && i === 0)!)
    expect(wrapTurn(second.theta - first.theta)).toBeCloseTo((2 * Math.PI) / (8 * 4), 9)
    expect(second.r).toBeCloseTo(first.r, 9)
  })

  it('gathers the particles onto the seeds at full Seeds', () => {
    const spots = (e: number): number => new Set(collect(goldenType, { ...SHARP, e }, 1, 4000).map(({ x, y }) => `${x.toFixed(9)},${y.toFixed(9)}`)).size
    expect(spots(1)).toBeLessThan(spots(0) / 4)
  })

  it('is smooth and self-similar, unlike Hopalong', () => {
    expect(goldenType.smooth).toBe(true)
    expect(goldenType.depthTwist).toBe(armPitch)
    expect(hopalongType.smooth).toBeUndefined()
    expect(hopalongType.depthTwist).toBeUndefined()
  })

  it('names all five knobs its own way', () => {
    ORBIT_KNOBS.forEach((knob) => {
      expect(goldenType.knobs[knob]?.name).toBeTruthy()
      expect(goldenType.knobs[knob]?.description).toBeTruthy()
    })
    expect(new Set(ORBIT_KNOBS.map((knob) => goldenType.knobs[knob]?.name)).size).toBe(5)
  })
})
