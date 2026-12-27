import { afterEach, describe, expect, it, vi } from 'vitest'

import { orbitConfig } from '../../config/orbit.config'
import {
  knobsAfterSwitch,
  armCount,
  armPlace,
  armsValue,
  goldenDrawn,
  FIBONACCI,
  GOLDEN_ANGLE,
  getOrbitType,
  goldenType,
  completeLayer,
  fillGrid,
  hopalongType,
  layerSeeds,
  turnCentre,
  sharedBounds,
  ORBIT_KNOBS,
  ORBIT_TYPES,
  orbitKnobText,
  openingOf,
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
  // No point to turn about (see `turnCentre`), so nothing is mirrored and the orbit is the plain attractor.
  const NO_CENTRE: OrbitParams = { a: 1, b: 0, c: 10, d: 1, e: 0 }

  it('draws the plain orbit, to the last bit, when four layers are traced side by side', () => {
    // Under FIGURE_POINTS nothing is reseeded either. 9 layers: two groups of four and one on its own.
    vi.spyOn(Math, 'random').mockImplementation(seededRandom())
    const before = originalHopalong(NO_CENTRE, 9, 400)
    vi.spyOn(Math, 'random').mockImplementation(seededRandom())
    const after = collect(hopalongType, NO_CENTRE, 9, 400).flatMap(({ x, y }) => [x, y])
    expect(after).toEqual(before)
  })

  it('places every particle on the original orbit or on the half-turn image of one of its layer', () => {
    vi.spyOn(Math, 'random').mockImplementation(seededRandom())
    const before = originalHopalong(DEFAULTS, 3, 2000)
    vi.spyOn(Math, 'random').mockImplementation(seededRandom())
    const after = collect(hopalongType, DEFAULTS, 3, 2000)
    const [centreX, centreY] = turnCentre(DEFAULTS)!
    const key = (x: number, y: number): string => `${x.toFixed(9)},${y.toFixed(9)}`
    let moved = 0
    for (let layer = 0; layer < 3; layer++) {
      const images = new Set<string>()
      for (let i = 0; i < 2000; i++) images.add(key(2 * centreX - before[(layer * 2000 + i) * 2]!, 2 * centreY - before[(layer * 2000 + i) * 2 + 1]!))
      for (let i = 0; i < 2000; i++) {
        const index = layer * 2000 + i
        const { x, y } = after[index]!
        if (x === before[index * 2]! && y === before[index * 2 + 1]!) continue
        moved++
        expect(images.has(key(x, y))).toBe(true)
      }
    }
    expect(moved).toBeGreaterThan(0)
    expect(moved).toBeLessThan(after.length / 2)
  })

  it('draws a layer of a few sprites as pairs facing each other across the centre', () => {
    // Sprites are written from the point they turn about, so that point is the origin here.
    const sprites: OrbitParams = { a: 2, b: 0.69, c: 5.6, d: 0.6, e: 0.8 }
    expect(turnCentre(sprites)).toBeDefined()
    vi.spyOn(Math, 'random').mockImplementation(seededRandom())
    const points = collect(hopalongType, sprites, 10, 20)
    for (let layer = 0; layer < 10; layer++) {
      const own = points.filter(({ s }) => s === layer)
      // A sprite counts as paired when another sits on its image, give or take the grid's reach (3% of the layer's size).
      const size = Math.max(...own.map(({ x, y }) => Math.max(Math.abs(x), Math.abs(y))))
      const paired = own.filter(({ x, y }) => own.some((other) => Math.abs(other.x + x) < 0.06 * size && Math.abs(other.y + y) < 0.06 * size))
      // At most one is left over when the unpaired ones were an odd number.
      expect(paired.length).toBeGreaterThanOrEqual(19)
    }
  })

  it('draws four sprites in a square around the origin', () => {
    // The first three hops from the origin are quarter turns around the turning point and the fourth jumps away: it takes the empty
    // corner instead.
    const corners = collect(hopalongType, { a: 2.5, b: 0.06, c: 5.9, d: 1, e: 0.5 }, 1, 4)
    const [first, second, third, fourth] = corners
    expect(third!.x).toBeCloseTo(-first!.x, 2)
    expect(third!.y).toBeCloseTo(-first!.y, 2)
    expect(fourth!.x).toBeCloseTo(-second!.x, 9)
    expect(fourth!.y).toBeCloseTo(-second!.y, 9)
    // A quarter turn from one corner to the next.
    expect(second!.x).toBeCloseTo(first!.y, 2)
    expect(second!.y).toBeCloseTo(-first!.x, 2)
    // The fit's box (everything written, plus the origin) is a square centred on the origin.
    const reach = (pick: (point: { x: number; y: number }) => number): number[] => [Math.min(0, ...corners.map(pick)), Math.max(0, ...corners.map(pick))]
    const [left, right] = reach(({ x }) => x)
    const [bottom, top] = reach(({ y }) => y)
    expect(left! + right!).toBeCloseTo(0, 2)
    expect(bottom! + top!).toBeCloseTo(0, 2)
    expect(right! - left!).toBeCloseTo(top! - bottom!, 2)
  })

  // The squareMandala preset: a chain of three circles, where a seed a hair off lands on the ring of circles around it instead.
  const SQUARE_MANDALA: OrbitParams = { a: 2.5, b: 0.06, c: 5.9, d: 1, e: 0.5 }

  const layerBoxes = (points: { s: number; x: number; y: number }[], layers: number): { xMin: number; xMax: number; yMin: number; yMax: number }[] =>
    Array.from({ length: layers }, (_, layer) => {
      const own = points.filter(({ s }) => s === layer)
      return {
        xMin: Math.min(...own.map(({ x }) => x)),
        xMax: Math.max(...own.map(({ x }) => x)),
        yMin: Math.min(...own.map(({ y }) => y)),
        yMax: Math.max(...own.map(({ y }) => y)),
      }
    })

  it('has every layer draw the same figure when the setting has one', () => {
    // Without the reseeding, some of these 20 layers land on the outer ring (about twice as wide) on most draws.
    for (let run = 0; run < 5; run++) {
      const random = seededRandom()
      for (let skip = 0; skip < run * 7; skip++) random()
      vi.spyOn(Math, 'random').mockImplementation(random)
      const boxes = layerBoxes(collect(hopalongType, SQUARE_MANDALA, 20, 4832), 20).slice(1)
      const widths = boxes.map(({ xMin, xMax }) => xMax - xMin)
      const heights = boxes.map(({ yMin, yMax }) => yMax - yMin)
      expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(0.3)
      expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.3)
      // The figure mirrors across a diagonal, so its box is square.
      expect(Math.abs(widths[0]! - heights[0]!)).toBeLessThan(0.01)
    }
  })

  it('draws all four circles of the square mandala in every layer', () => {
    vi.spyOn(Math, 'random').mockImplementation(seededRandom())
    const points = collect(hopalongType, SQUARE_MANDALA, 20, 4832)
    const [centreX, centreY] = turnCentre(SQUARE_MANDALA)!
    for (let layer = 1; layer < 20; layer++) {
      const quarters = [0, 0, 0, 0]
      points.filter(({ s }) => s === layer).forEach(({ x, y }) => {
        quarters[(x > centreX ? 1 : 0) + (y > centreY ? 2 : 0)]!++
      })
      // Without the completion the top left quarter (index 2) holds only the small lobes where the circles meet, under 4% of the layer.
      quarters.forEach((count) => expect(count).toBeGreaterThan(4832 * 0.12))
    }
  })

  it('leaves a figure that is already whole untouched and fills an empty half', () => {
    // A full ring around the centre: every image lands on the ring, so nothing moves.
    const ring = new Float64Array(2000)
    for (let i = 0; i < 1000; i++) {
      ring[i * 2] = 3 + Math.cos(i * 2.399963)
      ring[i * 2 + 1] = 1 + Math.sin(i * 2.399963)
    }
    const whole = Float64Array.from(ring)
    completeLayer(whole, 1000, [3, 1])
    expect([...whole]).toEqual([...ring])

    // The right half of that ring only: about half of its particles move to the left half, and the rest stay.
    const half = new Float64Array(2000)
    for (let i = 0; i < 1000; i++) {
      const turn = -Math.PI / 2 + ((i * 0.6180339887) % 1) * Math.PI
      half[i * 2] = 3 + Math.cos(turn)
      half[i * 2 + 1] = 1 + Math.sin(turn)
    }
    completeLayer(half, 1000, [3, 1])
    let left = 0
    for (let i = 0; i < 1000; i++) if (half[i * 2]! < 3) left++
    expect(left).toBeGreaterThan(350)
    expect(left).toBeLessThan(550)

    // A few sprites are read on the finest grid, a drawn figure coarser the fewer particles it has.
    expect(fillGrid(4)).toBe(128)
    expect(fillGrid(500)).toBe(46)
    expect(fillGrid(4832)).toBe(128)
    // No turning point on the right of the flip line.
    expect(turnCentre({ a: 1, b: 0, c: 10, d: 1, e: 0 })).toBeUndefined()
    // Two points right of the line satisfy the equation here, both too steep to turn about.
    expect(turnCentre({ a: 1.3, b: 1, c: 0.1, d: 1, e: 0 })).toBeUndefined()
  })

  it('reseeds only the layers that strayed, after the usual draws', () => {
    const draws: number[] = []
    const random = seededRandom()
    vi.spyOn(Math, 'random').mockImplementation(() => {
      const value = random()
      draws.push(value)
      return value
    })
    const seeds = layerSeeds(SQUARE_MANDALA, 20, 4832)
    expect(seeds[0]).toEqual([0, 0])
    const kept = seeds.filter(([x, y], s) => x === s * 0.005 * (1 - draws[s * 2]!) && y === s * 0.005 * (1 - draws[s * 2 + 1]!))
    expect(kept.length).toBeGreaterThanOrEqual(15)
    expect(kept.length).toBeLessThan(20)
  })

  it('tells the odd one out among four layers', () => {
    // Four layers is the app's default: three seeded ones, so two that agree are the figure.
    for (let run = 0; run < 20; run++) {
      const random = seededRandom()
      for (let skip = 0; skip < run * 8; skip++) random()
      vi.spyOn(Math, 'random').mockImplementation(random)
      const widths = layerBoxes(collect(hopalongType, SQUARE_MANDALA, 4, 4832), 4).slice(1).map(({ xMin, xMax }) => xMax - xMin)
      expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(0.3)
    }
  })

  it('reseeds a layer whose own range lies on the neighbouring orbit', () => {
    // Here nearly every seed within layer 1's range lands off the figure the other layers draw.
    const params: OrbitParams = { a: 6.3, b: 0.71, c: 9.4, d: 0.5, e: 0.4 }
    let found = 0
    for (let run = 0; run < 5; run++) {
      const random = seededRandom()
      for (let skip = 0; skip < run * 40; skip++) random()
      vi.spyOn(Math, 'random').mockImplementation(random)
      const boxes = layerBoxes(collect(hopalongType, params, 20, 4832), 20)
      const shared = sharedBounds(boxes)
      // Some draws split the layers too evenly for any figure to be the shared one.
      if (!shared) continue
      found++
      expect(Math.abs(boxes[1]!.xMin - shared.bounds.xMin)).toBeLessThanOrEqual(shared.slack)
      expect(Math.abs(boxes[1]!.xMax - shared.bounds.xMax)).toBeLessThanOrEqual(shared.slack)
      expect(Math.abs(boxes[1]!.yMin - shared.bounds.yMin)).toBeLessThanOrEqual(shared.slack)
      expect(Math.abs(boxes[1]!.yMax - shared.bounds.yMax)).toBeLessThanOrEqual(shared.slack)
    }
    expect(found).toBeGreaterThanOrEqual(3)
  })

  it('moves nothing when there is no point to turn about', () => {
    const params: OrbitParams = { a: 1.31, b: 0.9, c: 6.32, d: 0.69, e: 0.59 }
    expect(turnCentre(params)).toBeUndefined()
    vi.spyOn(Math, 'random').mockImplementation(seededRandom())
    const before = originalHopalong(params, 3, 2000)
    vi.spyOn(Math, 'random').mockImplementation(seededRandom())
    expect(collect(hopalongType, params, 3, 2000).flatMap(({ x, y }) => [x, y])).toEqual(before)
  })

  it('finds the turning point where hopping towards it does not settle', () => {
    const cusp: OrbitParams = { a: 3.5, b: 1, c: 1.5, d: 0, e: 0 }
    const [x, y] = turnCentre(cusp)!
    expect(x).toBeCloseTo(1.535, 3)
    expect(y).toBeCloseTo(cusp.a - x, 12)
    expect(2 * x + Math.abs(cusp.b * x - cusp.c) ** 0.25).toBeCloseTo(cusp.a + cusp.e - cusp.d, 9)
    // Three points satisfy the equation here: the first is the one hopping from 0 settles on.
    let first = 0
    for (let i = 0; i < 200; i++) first = (2.2 - Math.abs(first - 1) ** 0.25) / 2
    expect(turnCentre({ a: 2.2, b: 1, c: 1, d: 0, e: 0 })![0]).toBeCloseTo(first, 9)
  })

  it('leaves a setting with no shared figure alone', () => {
    const box = (size: number): { xMin: number; xMax: number; yMin: number; yMax: number } => ({ xMin: -size, xMax: size, yMin: -size, yMax: size })
    expect(sharedBounds([box(1), box(10), box(14), box(19), box(25), box(31)])).toBeUndefined()
    expect(sharedBounds([box(1), box(10), box(10), box(10.1), box(25), box(10)])?.bounds).toEqual(box(10))
    // Two of three seeded layers are enough to tell the third is off.
    expect(sharedBounds([box(1), box(10), box(10), box(25)])?.bounds).toEqual(box(10))
    expect(sharedBounds([box(1), box(10), box(18), box(25)])).toBeUndefined()
    // Too few layers to tell which is the odd one out.
    expect(sharedBounds([box(1), box(10), box(10)])).toBeUndefined()

    // A few sprites per layer are not a figure: the seeds are the first draws and nothing more is drawn.
    const sprites: OrbitParams = { a: 2, b: 0.69, c: 5.6, d: 0.6, e: 0.8 }
    let draws = 0
    const random = seededRandom()
    vi.spyOn(Math, 'random').mockImplementation(() => {
      draws++
      return random()
    })
    layerSeeds(sprites, 10, 20)
    expect(draws).toBe(20)
  })

  it('keeps the default knob names and defaults', () => {
    expect(hopalongType.knobs).toEqual({})
    expect(hopalongType.defaults).toEqual({ a: orbitConfig.A_DEFAULT, b: orbitConfig.B_DEFAULT, c: orbitConfig.C_DEFAULT, d: orbitConfig.D_DEFAULT, e: orbitConfig.E_DEFAULT })
    expect(hopalongType.smooth).toBeUndefined()
    expect(orbitKnobText(hopalongType, 'a', { name: 'Radius', description: 'size' }).name).toBe('Radius')
  })
})

describe('Golden', () => {
  /** Sharp (no scatter), smooth lines (no seeds), on the golden angle, 5 arms, one layer: the bare geometry. */
  const SHARP: OrbitParams = { a: 1, b: armsValue(5), c: 10, d: 0, e: 0 }
  const polar = ({ x, y }: { x: number; y: number }): { r: number; theta: number } => ({ r: Math.hypot(x, y), theta: Math.atan2(y, x) })

  it('turns exactly the golden angle at Drift 0', () => {
    expect(seedAngle(0)).toBe(GOLDEN_ANGLE)
    expect(GOLDEN_ANGLE * (180 / Math.PI)).toBeCloseTo(137.508, 3)
    expect(seedAngle(0.5)).toBeGreaterThan(GOLDEN_ANGLE)
    // The beat kick can push below 0, which turns the other way.
    expect(seedAngle(-0.5)).toBeLessThan(GOLDEN_ANGLE)
    // Easing out: the first step off golden moves the angle far less than the same step near the top.
    expect(seedAngle(0.01) - seedAngle(0)).toBeLessThan((seedAngle(1) - seedAngle(0.99)) / 10)
  })

  it('draws the same number on every arm, leaving out the few left over', () => {
    // 1000 over 55 arms: 18 on each, the last 10 left out.
    expect(goldenDrawn(1000, 55)).toBe(990)
    expect(goldenType.drawn?.({ ...DEFAULTS, b: armsValue(55) }, 1000)).toBe(990)
    expect(goldenDrawn(1000, 8)).toBe(1000)
    expect(goldenDrawn(30, 55)).toBe(30)
    const places = Array.from({ length: 990 }, (_, i) => armPlace(i, 1000, 55))
    for (let arm = 0; arm < 55; arm++) {
      const depths = places.filter((place) => place.arm === arm).map(({ depth }) => depth)
      expect(depths).toHaveLength(18)
      expect(Math.min(...depths)).toBe(0)
      expect(Math.max(...depths)).toBe(1)
    }
    // No two drawn particles on one spot, so none draws brighter.
    const points = collect(goldenType, { ...SHARP, b: armsValue(13), d: 0 }, 1, 1000).slice(0, goldenDrawn(1000, 13))
    expect(new Set(points.map(({ x, y }) => `${x.toFixed(9)}:${y.toFixed(9)}`)).size).toBe(points.length)
  })

  it('steps Arms through the Fibonacci numbers', () => {
    expect(FIBONACCI.map((arms) => armCount(armsValue(arms)))).toEqual([...FIBONACCI])
    expect(armCount(0)).toBe(1)
    expect(armCount(0.5)).toBe(8)
    expect(armCount(1)).toBe(55)
    expect(armCount(-1)).toBe(1)
    expect(armCount(2)).toBe(55)
  })

  it.each([3, 5, 8, 13, 21] as const)('draws %i arms that are golden spirals at the golden angle, growing by φ every quarter turn', (arms) => {
    const points = collect(goldenType, { ...SHARP, b: armsValue(arms) }, 1, arms * 200)
    // Particles `arms` apart are neighbours on one arm (arm 0 here).
    for (let k = 0; k < 150; k += 10) {
      const outer = polar(points[k * arms]!)
      const inner = polar(points[(k + 1) * arms]!)
      const growth = Math.log(outer.r / inner.r)
      const turn = Math.abs(wrapTurn(inner.theta - outer.theta))
      expect(growth / turn).toBeCloseTo(Math.log(PHI) / (Math.PI / 2), 6)
    }
  })

  it('opens the middle as Radius rises, like a tunnel', () => {
    const innermost = (a: number): number => Math.min(...collect(goldenType, { ...SHARP, a }, 1, 2000).map((point) => polar(point).r))
    const outermost = Math.max(...collect(goldenType, { ...SHARP, a: 4 }, 1, 2000).map((point) => polar(point).r))
    expect(innermost(1)).toBeLessThan(outermost * 0.001)
    expect(innermost(4) / outermost).toBeCloseTo(openingOf(4), 1)
    expect(innermost(10)).toBeGreaterThan(innermost(4))
  })

  it('curls the arms the other way as Drift passes where they run straight', () => {
    const turnPerStep = (e: number): number => wrapTurn(5 * seedAngle(e))
    expect(Math.sign(turnPerStep(1))).not.toBe(Math.sign(turnPerStep(0)))
  })

  it('sets each color layer a share of the gap between arms further round', () => {
    const points = collect(goldenType, SHARP, 4, 1000)
    const first = polar(points.find(({ s, i }) => s === 0 && i === 0)!)
    const second = polar(points.find(({ s, i }) => s === 1 && i === 0)!)
    expect(wrapTurn(second.theta - first.theta)).toBeCloseTo((2 * Math.PI) / (5 * 4), 9)
    expect(second.r).toBeCloseTo(first.r, 9)
  })

  it('gathers the particles onto the seeds as Seeds rises', () => {
    const spots = (d: number): number => new Set(collect(goldenType, { ...SHARP, d }, 1, 4000).map(({ x, y }) => `${x.toFixed(9)},${y.toFixed(9)}`)).size
    expect(spots(1)).toBeLessThan(spots(0) / 4)
  })

  it('kicks by moving the detune, and nothing but Drift', () => {
    const kicked = goldenType.kick!(SHARP, 0.25)
    expect({ ...kicked, e: 0 }).toEqual(SHARP)
    // The detune (Drift squared, signed) moves by the kick, wherever Drift rests.
    const detune = (e: number): number => Math.sign(e) * e * e
    expect(detune(kicked.e)).toBeCloseTo(0.25)
    expect(detune(goldenType.kick!(SHARP, -0.25).e)).toBeCloseTo(-0.25)
    expect(detune(goldenType.kick!({ ...SHARP, e: 0.5 }, 0.25).e)).toBeCloseTo(0.5)
  })

  it('reads Arms as the arm count and snaps between counts', () => {
    const arms = goldenType.knobs.b!
    expect(arms.format?.(armsValue(8))).toBe('8')
    expect(arms.format?.(4 / 9)).toBe('8')
    expect(armCount(armsValue(5) + arms.step!)).toBe(8)
  })

  it('starts from Hopalong\'s defaults: a narrow eight-arm tunnel of sunflower seeds on the golden angle', () => {
    expect(goldenType.defaults).toEqual(hopalongType.defaults)
    expect(armCount(goldenType.defaults.b)).toBe(8)
    expect(goldenType.defaults.d).toBe(0.5)
    expect(seedAngle(goldenType.defaults.e)).toBe(GOLDEN_ANGLE)
    expect(openingOf(goldenType.defaults.a)).toBeGreaterThan(0.08)
    expect(openingOf(goldenType.defaults.a)).toBeLessThan(0.12)
    expect(goldenType.smooth).toBe(true)
    expect(goldenType.centered).toBe(true)
  })

  it('keeps Radius, Sharpness and Drift named as on Hopalong', () => {
    expect(goldenType.knobs.a?.name).toBe('Radius')
    expect(goldenType.knobs.c?.name).toBe('Sharpness')
    expect(goldenType.knobs.e?.name).toBe('Drift')
    ORBIT_KNOBS.forEach((knob) => expect(goldenType.knobs[knob]?.description).toBeTruthy())
  })
})

describe('switching types', () => {
  const NAMES = { a: 'Radius', b: 'Spread', c: 'Sharpness', d: 'Shift', e: 'Drift' } as const
  const tuned: OrbitParams = { a: 7, b: 0.8, c: 3, d: 0.2, e: 0.4 }

  it('keeps the knobs both types name the same and resets the ones they read differently', () => {
    expect(knobsAfterSwitch(hopalongType, goldenType, tuned, NAMES)).toEqual({ a: 7, b: goldenType.defaults.b, c: 3, d: goldenType.defaults.d, e: 0.4 })
    expect(knobsAfterSwitch(goldenType, hopalongType, tuned, NAMES)).toEqual({ a: 7, b: hopalongType.defaults.b, c: 3, d: hopalongType.defaults.d, e: 0.4 })
  })

  it('changes nothing when switching to the same type', () => {
    expect(knobsAfterSwitch(goldenType, goldenType, tuned, NAMES)).toEqual(tuned)
  })
})
