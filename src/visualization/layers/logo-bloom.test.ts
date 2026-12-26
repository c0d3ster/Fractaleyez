import { describe, expect, it } from 'vitest'

import { logoConfig } from '../../config/logo.config'
import {
  BLOOM_SHAPES,
  BLOOM_STRIDE,
  CYCLE_MAX_STEPS,
  CYCLE_START,
  MIN_COPY_PX,
  REACTIVE_FALL_MS,
  REACTIVE_MIN_HIT,
  REACTIVE_PEAK_FALL_MS,
  REACTIVE_RISE_MS,
  RING_REACH,
  ROUND_EDGE,
  SPIRAL_CURL,
  SPIRAL_REACH,
  TREE_REACH,
  bloomDepth,
  bloomGenerations,
  bloomKnobs,
  cycleBeat,
  cycleGenerations,
  cycleSteps,
  edgeGap,
  followPeak,
  followReactive,
  getBloomShape,
  hitStrength,
  layoutBloom,
  reactiveTarget,
  spiralStep,
  treeBranches,
  treeFan,
  treeTrunk,
  type BloomKnobs,
  type BloomShape,
  type Edge,
} from './logo-bloom'

type Copy = { x: number; y: number; size: number; angle: number; alpha: number }

const shape = (key: string): BloomShape => {
  const found = getBloomShape(key)
  if (!found) throw new Error(`no shape ${key}`)
  return found
}

const layout = (s: BloomShape, knobs: BloomKnobs, generations: number, grown = generations, rootPx = 1000, edge: Edge = ROUND_EDGE): Copy[] => {
  const out = new Float32Array(20_000 * BLOOM_STRIDE)
  const count = layoutBloom(s, knobs, edge, generations, grown, rootPx, out)
  return Array.from({ length: count }, (_, i) => {
    const [x = 0, y = 0, size = 0, angle = 0, alpha = 0] = out.subarray(i * BLOOM_STRIDE, (i + 1) * BLOOM_STRIDE)
    return { x, y, size, angle, alpha }
  })
}

const RING = shape('ring')
const RING_KNOBS: BloomKnobs = { copies: 6, shrink: 0.36, reach: 0.95, twist: 0 }
// Where RING_KNOBS' children sit: Reach, scaled for Ring.
const R = 0.95 * RING_REACH
// The knobs every shape starts from (logo.config.ts).
const DEFAULT_KNOBS: BloomKnobs = { copies: 4, shrink: 0.5, reach: 1.05, twist: 0 }

describe('BLOOM_SHAPES', () => {
  it('are the logo Types after Single and Zoom, in picker order', () => {
    expect(BLOOM_SHAPES.map(({ key }) => key)).toEqual(logoConfig.type_OPTIONS.slice(2))
  })

  it('Ring is a Sierpinski triangle at 3 copies: three copies at the corners of a triangle', () => {
    const children = layout(RING, { copies: 3, shrink: 0.5, reach: 1, twist: 0 }, 1).slice(0, 3)
    expect(children.map(({ x, y }) => Math.hypot(x, y))).toEqual([1, 1, 1].map(() => expect.closeTo(RING_REACH)))
    expect(children[0]!.y).toBeCloseTo(RING_REACH)
  })
})

describe('bloomDepth', () => {
  const TREE = shape('tree')
  const CAP = 1600
  const STEADY = 600

  it('is the plain depth with the root at its stored size', () => {
    expect(bloomDepth(TREE, DEFAULT_KNOBS, ROUND_EDGE, STEADY, STEADY, CAP)).toEqual({ generations: bloomGenerations(TREE, DEFAULT_KNOBS, ROUND_EDGE, STEADY, CAP), drawPx: STEADY })
  })

  it('keeps one depth, within the cap, as the root follows a head of changing size', () => {
    const roots = [40, 100, 141, 143, 200, 600, 900]
    const depths = roots.map((rootPx) => bloomDepth(TREE, DEFAULT_KNOBS, ROUND_EDGE, rootPx, STEADY, CAP))
    expect(new Set(depths.map(({ generations }) => generations)).size).toBe(1)
    depths.forEach(({ generations, drawPx }) => {
      expect(layout(TREE, DEFAULT_KNOBS, generations, generations, drawPx).length).toBeLessThanOrEqual(CAP)
    })
  })
})

describe('bloomGenerations', () => {
  it('goes down to where copies are under the pixel cutoff', () => {
    // 300 px root: 0.36^4 * 300 = 5.0 px, 0.36^5 * 300 = 1.8 px.
    expect(bloomGenerations(RING, RING_KNOBS, ROUND_EDGE, 300, 10_000)).toBe(4)
  })

  it('drops whole generations to stay under the cap', () => {
    const eight = { ...RING_KNOBS, copies: 8 }
    expect(bloomGenerations(RING, eight, ROUND_EDGE, 1e6, 1000)).toBe(3) // 585 fits, 4681 does not
    expect(bloomGenerations(RING, eight, ROUND_EDGE, 1e6, 300)).toBe(2) // the Saver cap: 73
  })

  it('keeps the root even when nothing else fits', () => {
    expect(bloomGenerations(RING, RING_KNOBS, ROUND_EDGE, 2, 10_000)).toBe(0)
  })

  it('runs a spiral arm deep at the shared default Shrink, one copy per arm per generation', () => {
    const spiral = shape('spiral')
    const generations = bloomGenerations(spiral, DEFAULT_KNOBS, ROUND_EDGE, 300, 10_000)
    expect(generations).toBeGreaterThan(20)
    expect(layout(spiral, DEFAULT_KNOBS, generations, generations, 300)).toHaveLength(1 + 4 * generations)
  })

  it('gives every shape a real bloom at the shared default knobs', () => {
    BLOOM_SHAPES.forEach((s) => expect(bloomGenerations(s, DEFAULT_KNOBS, ROUND_EDGE, 300, 10_000)).toBeGreaterThanOrEqual(3))
  })
})

describe('layoutBloom', () => {
  it('puts the root last, at the origin, at full size', () => {
    const copies = layout(RING, RING_KNOBS, 2)
    expect(copies).toHaveLength(1 + 6 + 36)
    expect(copies.at(-1)).toEqual({ x: 0, y: 0, size: 1, angle: 0, alpha: 1 })
  })

  it('draws smallest first', () => {
    const sizes = layout(RING, RING_KNOBS, 3).map(({ size }) => size)
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b))
  })

  it('rings the first generation around the root at Reach (scaled for Ring), starting straight up and going clockwise', () => {
    const children = layout(RING, RING_KNOBS, 1).slice(0, 6)
    children.forEach(({ x, y, size }) => {
      expect(Math.hypot(x, y)).toBeCloseTo(R)
      expect(size).toBeCloseTo(0.36)
    })
    expect(children[0]!.y).toBeCloseTo(R)
    expect(children[1]!.x).toBeGreaterThan(0)
  })

  it('places a grandchild around its own parent, scaled by Shrink', () => {
    const first = layout(RING, RING_KNOBS, 2)[0]!
    expect(first.size).toBeCloseTo(0.36 * 0.36)
    expect(first.y).toBeCloseTo(R + R * 0.36)
  })

  it('turns each generation by Twist, and turns its children with it', () => {
    const twist = 0.35
    const copies = layout(RING, { ...RING_KNOBS, twist }, 2)
    const child = copies.at(-7)!
    const grandchild = copies[0]!
    expect(child.angle).toBeCloseTo(twist)
    expect(grandchild.angle).toBeCloseTo(2 * twist)
    expect(grandchild.x - child.x).toBeCloseTo(R * 0.36 * Math.sin(twist))
    expect(grandchild.y - child.y).toBeCloseTo(R * 0.36 * Math.cos(twist))
  })

  it('grows generations one after another, each sprouting from its parent', () => {
    const half = layout(RING, RING_KNOBS, 3, 1.5)
    // Generation 1 in place, generation 2 halfway (eased), generation 3 not started.
    expect(half).toHaveLength(1 + 6 + 36)
    expect(half[0]!.size).toBeCloseTo(0.36 * 0.36 * 0.5)
    expect(half[0]!.y).toBeCloseTo(R + R * 0.36 * 0.5)
    expect(layout(RING, RING_KNOBS, 3, 0)).toHaveLength(1)
  })

  it('fades in copies just over the pixel cutoff and leaves out the ones under it', () => {
    // 100 px root: generation 2 is 13 px (opaque), generation 3 4.7 px (fading), generation 4 1.7 px (left out).
    const copies = layout(RING, RING_KNOBS, 4, 4, 100)
    expect(copies).toHaveLength(1 + 6 + 36 + 216)
    expect(copies[0]!.alpha).toBeCloseTo((0.36 ** 3 * 100 - MIN_COPY_PX) / MIN_COPY_PX)
    expect(copies.at(-2)!.alpha).toBe(1)
  })
})

describe('bloomKnobs', () => {
  it('takes Twist in degrees from the slider and lays out in radians', () => {
    expect(bloomKnobs(4, 0.5, 1.05, 90).twist).toBeCloseTo(Math.PI / 2)
    expect(bloomKnobs(4, 0.5, 1.05, -26).twist).toBeCloseTo(-SPIRAL_CURL, 1)
  })
})

describe('edgeGap', () => {
  it('measures Reach from the middle, so the gap past the edge is Reach - 1, tucking in a little below 1', () => {
    expect(edgeGap(1.05)).toBeCloseTo(0.05)
    expect(edgeGap(0.9)).toBeCloseTo(-0.1)
    expect(edgeGap(0)).toBe(-0.3)
  })
})

describe('Edge', () => {
  const EDGE = shape('edge')
  // A logo twice as wide as it is tall: its edge is 1 out to the sides and 0.5 up and down.
  const wide: Edge = (direction) => {
    const s = Math.sin(direction)
    const c = Math.cos(direction)
    return 1 / Math.hypot(s / 1, c / 0.5)
  }

  it('sprouts each copy from the edge in its direction and lands it Reach - 1 past the edge, facing out', () => {
    const knobs = { copies: 4, shrink: 0.5, reach: 1.1, twist: 0 }
    const [up, right] = layout(EDGE, knobs, 1, 1, 1000, wide)
    // Facing up, its bottom edge (0.5 * 0.5) meets the parent's top edge (0.5) plus the gap.
    expect(up!.y).toBeCloseTo(0.5 + 0.25 + 0.1)
    expect(up!.angle).toBeCloseTo(0)
    // Facing right (turned a quarter), its bottom edge is still 0.25 back toward the parent's side edge (1).
    expect(right!.x).toBeCloseTo(1 + 0.25 + 0.1)
    expect(right!.angle).toBeCloseTo(Math.PI / 2)
  })

  it('starts a sprout on the parent\'s edge, not its middle', () => {
    const [up] = layout(EDGE, { copies: 4, shrink: 0.5, reach: 1.1, twist: 0 }, 1, 1e-4, 1000, wide)
    expect(up!.y).toBeCloseTo(0.5, 3)
    expect(up!.size).toBeCloseTo(0, 3)
  })
})

describe('Tree', () => {
  const TREE = shape('tree')

  it('grows a trunk straight up and branches fanned evenly either side, smaller toward the outside', () => {
    const children = layout(TREE, { copies: 5, shrink: 0.5, reach: 1.1, twist: 0 }, 1).slice(0, 5)
    const fan = treeFan(5)
    expect(children.map(({ angle }) => angle)).toEqual([-fan, -fan / 2, 0, fan / 2, fan].map((a) => expect.closeTo(a)))
    expect(children[2]!.size).toBeCloseTo(treeTrunk(0.5))
    expect(children[0]!.size).toBeCloseTo(treeTrunk(0.5) * 0.57)
    expect(children[0]!.x).toBeCloseTo(-children[4]!.x)
  })

  it('keeps its trunk for any Copies, growing branches in pairs', () => {
    expect([1, 2, 3, 4, 5, 8].map(treeBranches)).toEqual([1, 3, 3, 5, 5, 9])
    const four = layout(TREE, { copies: 4, shrink: 0.5, reach: 1.1, twist: 0 }, 1).slice(0, 5)
    expect(four[2]!.angle).toBeCloseTo(0)
  })

  it('takes a gentler trunk step from Shrink, the 0.6 it was tuned at for the shared 0.5', () => {
    expect(treeTrunk(0.5)).toBeCloseTo(0.6, 2)
  })

  it('sits a quarter past the edge at the shared default Reach', () => {
    expect(edgeGap(1.05 * TREE_REACH)).toBeCloseTo(0.25)
  })

  it('fans the default three at the tuned angle', () => {
    expect(treeFan(3)).toBeCloseTo(0.9)
  })
})

describe('Spiral', () => {
  const SPIRAL = shape('spiral')
  const withCopies = (copies: number): BloomKnobs => ({ ...DEFAULT_KNOBS, copies })

  it('sends out one arm per copy, each facing out, then carries each arm on from its top edge', () => {
    const knobs = { copies: 4, shrink: 0.5, reach: 0.9, twist: 0.1 }
    const copies = layout(SPIRAL, knobs, 2)
    const firsts = copies.slice(4, 8)
    expect(firsts.map(({ angle }) => angle)).toEqual([0, Math.PI / 2, Math.PI, 1.5 * Math.PI].map((a) => expect.closeTo(a)))
    // The second copy of the up arm sits Reach further along it (scaled by its parent), turned the base curl plus Twist, a gentle step
    // smaller.
    const next = copies[0]!
    expect(next.x).toBeCloseTo(0)
    expect(next.y).toBeCloseTo(0.9 * SPIRAL_REACH * (1 + 0.8))
    expect(next.angle).toBeCloseTo(SPIRAL_CURL + 0.1)
    expect(next.size).toBeCloseTo(0.8 * spiralStep(0.5))
  })

  it('takes a gentle step along the arm from Shrink, so the shared 0.5 gives long arms', () => {
    expect(spiralStep(0.5)).toBeCloseTo(0.9, 2)
    expect(spiralStep(0.2)).toBeLessThan(spiralStep(0.5))
    expect(spiralStep(0.95)).toBeLessThan(1)
  })

  it('takes one arm per copy, for every Copies on the slider', () => {
    for (let copies = 1; copies <= 8; copies++) {
      const firsts = layout(SPIRAL, withCopies(copies), 1).slice(0, copies)
      expect(firsts).toHaveLength(copies)
      expect(firsts.map(({ angle }) => angle)).toEqual(Array.from({ length: copies }, (_, k) => expect.closeTo((2 * Math.PI * k) / copies)))
    }
  })
})

describe('Reactive', () => {
  it('stays idle with no beat, however loud or noisy the room', () => {
    expect(reactiveTarget(1, 0)).toBe(0)
    expect(reactiveTarget(0.8, -0.1)).toBe(0)
  })

  it('springs out on a beat by the hit\'s strength and falls back with the beat', () => {
    expect(reactiveTarget(1, 1)).toBe(1)
    expect(reactiveTarget(0.6, 1)).toBeCloseTo(0.6)
    expect(reactiveTarget(0.6, 0.5)).toBeCloseTo(0.3)
  })

  it('shows at least a quarter for any beat, all of it only for a hit as big as the recent peak', () => {
    expect(hitStrength(1.5, 1.5, 3.5)).toBeCloseTo(REACTIVE_MIN_HIT)
    expect(hitStrength(3.5, 1.5, 3.5)).toBe(1)
    // Halfway from the average to the peak stays small.
    expect(hitStrength(2.5, 1.5, 3.5)).toBeLessThan(0.45)
  })

  it('means the same at any volume', () => {
    expect(hitStrength(2.5, 1.5, 3.5)).toBeCloseTo(hitStrength(25, 15, 35))
  })

  it('keeps the peak for a few seconds, easing back toward the average', () => {
    expect(followPeak(30, 45, 20, 16)).toBe(45)
    expect(followPeak(45, 20, 20, REACTIVE_PEAK_FALL_MS)).toBeCloseTo(20 + 25 * Math.exp(-1))
  })

  it('rises at once and falls back over a few tenths of a second', () => {
    expect(followReactive(0, 1, REACTIVE_RISE_MS)).toBeCloseTo(1 - Math.exp(-1))
    expect(followReactive(1, 0, REACTIVE_FALL_MS)).toBeCloseTo(Math.exp(-1))
  })
})

describe('Cycle', () => {
  const run = (beats: number, generations: number): { steps: number[]; nexts: number[] } => {
    let state = CYCLE_START
    const steps: number[] = []
    const nexts: number[] = []
    for (let beat = 1; beat <= beats; beat++) {
      state = cycleBeat(state, generations)
      steps.push(state.step)
      if (state.step === 0) nexts.push(beat)
    }
    return { steps, nexts }
  }

  it('grows a generation a beat all the way out, pulls back a generation a beat to the logo alone, then out again', () => {
    const { steps, nexts } = run(10, 4)
    expect(steps).toEqual([1, 2, 3, 4, 3, 2, 1, 0, 1, 2])
    expect(nexts).toEqual([8])
  })

  it('takes at most six beats each way however deep the bloom, a spiral arm moving several generations a beat', () => {
    const { steps, nexts } = run(12, 37)
    expect(steps).toEqual([1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1, 0])
    expect(nexts).toEqual([12])
    expect(cycleSteps(37)).toBe(CYCLE_MAX_STEPS)
    expect(cycleGenerations(6, 37)).toBe(37)
  })

  it('starts a deep bloom small and grows its steps: a couple of copies per arm first, more as they get smaller', () => {
    const shown = [1, 2, 3, 4, 5, 6].map((step) => Math.round(cycleGenerations(step, 37)))
    expect(shown).toEqual([3, 7, 13, 20, 28, 37])
    const added = shown.map((g, i) => g - (shown[i - 1] ?? 0))
    expect(added).toEqual([...added].sort((a, b) => a - b))
  })

  it('steps a shallow bloom a generation a beat', () => {
    expect([1, 2, 3, 4, 5].map((step) => cycleGenerations(step, 5))).toEqual([1, 2, 3, 4, 5])
  })

  it('turns at a bloom that has grown shallower since', () => {
    expect(cycleBeat({ step: 6, inward: false }, 4)).toEqual({ step: 4, inward: true })
    expect(cycleBeat({ step: 6, inward: true }, 4)).toEqual({ step: 3, inward: true })
    expect(cycleGenerations(2, 4)).toBe(2)
  })
})
