import { afterEach, describe, expect, it, vi } from 'vitest'

import { orbitConfig } from '../../config/orbit.config'
import {
  GOLDEN_ANGLE,
  getOrbitType,
  goldenType,
  hopalongType,
  ORBIT_KNOBS,
  ORBIT_TYPES,
  orbitKnobText,
  radiusExponent,
  seedAngle,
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
  it('turns exactly the golden angle at the middle of Angle', () => {
    expect(seedAngle(0.5)).toBe(GOLDEN_ANGLE)
    expect(GOLDEN_ANGLE * (180 / Math.PI)).toBeCloseTo(137.508, 3)
    expect(seedAngle(0.6)).toBeGreaterThan(GOLDEN_ANGLE)
    expect(seedAngle(0.4)).toBeLessThan(GOLDEN_ANGLE)
    // Easing out: the first step off the middle moves the angle far less than the same step near the end.
    expect(seedAngle(0.51) - seedAngle(0.5)).toBeLessThan((seedAngle(1) - seedAngle(0.99)) / 10)
  })

  it('spreads seeds evenly over the disc at the middle of Pull', () => {
    expect(radiusExponent(0.5)).toBeCloseTo(0.5)
    expect(radiusExponent(1)).toBeGreaterThan(radiusExponent(0))
  })

  it('places each seed a golden angle round from the last when sharp and untwisted', () => {
    const points = collect(goldenType, { ...DEFAULTS, a: 1, c: 10, e: 0 }, 1, 50)
    for (let n = 1; n < points.length; n++) {
      const turn = Math.atan2(points[n]!.y, points[n]!.x) - Math.atan2(points[n - 1]!.y, points[n - 1]!.x)
      const wrapped = ((turn % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
      expect(wrapped).toBeCloseTo(GOLDEN_ANGLE, 9)
    }
  })

  it('grows the radius like the square root of the seed number at the middle of Pull', () => {
    const points = collect(goldenType, { ...DEFAULTS, a: 1, c: 10 }, 1, 400)
    const radius = (n: number): number => Math.hypot(points[n - 1]!.x, points[n - 1]!.y)
    expect(radius(400) / radius(100)).toBeCloseTo(2, 9)
  })

  it('opens a hole in the middle as Core rises', () => {
    const innermost = (a: number): number => Math.min(...collect(goldenType, { ...DEFAULTS, a, c: 10 }, 1, 2000).map(({ x, y }) => Math.hypot(x, y)))
    expect(innermost(10)).toBeGreaterThan(innermost(1) * 5)
  })

  it('names all five knobs its own way', () => {
    ORBIT_KNOBS.forEach((knob) => {
      expect(goldenType.knobs[knob]?.name).toBeTruthy()
      expect(goldenType.knobs[knob]?.description).toBeTruthy()
    })
    expect(new Set(ORBIT_KNOBS.map((knob) => goldenType.knobs[knob]?.name)).size).toBe(5)
  })
})
