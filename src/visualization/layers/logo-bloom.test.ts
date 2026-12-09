import { describe, expect, it } from 'vitest'

import { logoConfig } from '../../config/logo.config'
import {
  BLOOM_SHAPES,
  BLOOM_STRIDE,
  CYCLE_START,
  MIN_COPY_PX,
  REACTIVE_FALL_MS,
  REACTIVE_PEAK_FALL_MS,
  REACTIVE_RISE_MS,
  ROUND_EDGE,
  bloomGenerations,
  cycleBeat,
  followPeak,
  followReactive,
  getBloomShape,
  layoutBloom,
  nextBloomShape,
  reactiveTarget,
  treeFan,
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

describe('BLOOM_SHAPES', () => {
  it('are the logo Types after Single and Zoom, in picker order', () => {
    expect(BLOOM_SHAPES.map(({ key }) => key)).toEqual(logoConfig.type_OPTIONS.slice(2))
  })

  it('Ring is a Sierpinski triangle at 3 copies: three copies at the corners of a triangle', () => {
    const children = layout(RING, { copies: 3, shrink: 0.5, reach: 1, twist: 0 }, 1).slice(0, 3)
    expect(children.map(({ x, y }) => Math.hypot(x, y))).toEqual([1, 1, 1].map((d) => expect.closeTo(d)))
    expect(children[0]!.y).toBeCloseTo(1)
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

  it('runs a spiral arm deep, one copy per arm per generation', () => {
    const spiral = shape('spiral')
    const generations = bloomGenerations(spiral, spiral.defaults, ROUND_EDGE, 300, 10_000)
    expect(generations).toBeGreaterThan(20)
    expect(layout(spiral, spiral.defaults, generations, generations, 300)).toHaveLength(1 + 4 * generations)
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

  it('rings the first generation around the root at Reach, starting straight up and going clockwise', () => {
    const children = layout(RING, RING_KNOBS, 1).slice(0, 6)
    children.forEach(({ x, y, size }) => {
      expect(Math.hypot(x, y)).toBeCloseTo(0.95)
      expect(size).toBeCloseTo(0.36)
    })
    expect(children[0]!.y).toBeCloseTo(0.95)
    expect(children[1]!.x).toBeGreaterThan(0)
  })

  it('places a grandchild around its own parent, scaled by Shrink', () => {
    const first = layout(RING, RING_KNOBS, 2)[0]!
    expect(first.size).toBeCloseTo(0.36 * 0.36)
    expect(first.y).toBeCloseTo(0.95 + 0.95 * 0.36)
  })

  it('turns each generation by Twist, and turns its children with it', () => {
    const twist = 0.35
    const copies = layout(RING, { ...RING_KNOBS, twist }, 2)
    const child = copies.at(-7)!
    const grandchild = copies[0]!
    expect(child.angle).toBeCloseTo(twist)
    expect(grandchild.angle).toBeCloseTo(2 * twist)
    expect(grandchild.x - child.x).toBeCloseTo(0.95 * 0.36 * Math.sin(twist))
    expect(grandchild.y - child.y).toBeCloseTo(0.95 * 0.36 * Math.cos(twist))
  })

  it('grows generations one after another, each sprouting from its parent', () => {
    const half = layout(RING, RING_KNOBS, 3, 1.5)
    // Generation 1 in place, generation 2 halfway (eased), generation 3 not started.
    expect(half).toHaveLength(1 + 6 + 36)
    expect(half[0]!.size).toBeCloseTo(0.36 * 0.36 * 0.5)
    expect(half[0]!.y).toBeCloseTo(0.95 + 0.95 * 0.36 * 0.5)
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

describe('Edge', () => {
  const EDGE = shape('edge')
  // A logo twice as wide as it is tall: its edge is 1 out to the sides and 0.5 up and down.
  const wide: Edge = (direction) => {
    const s = Math.sin(direction)
    const c = Math.cos(direction)
    return 1 / Math.hypot(s / 1, c / 0.5)
  }

  it('sprouts each copy from the edge in its direction and lands it Reach past the edge, facing out', () => {
    const knobs = { copies: 4, shrink: 0.5, reach: 0.1, twist: 0 }
    const [up, right] = layout(EDGE, knobs, 1, 1, 1000, wide)
    // Facing up, its bottom edge (0.5 * 0.5) meets the parent's top edge (0.5) plus the gap.
    expect(up!.y).toBeCloseTo(0.5 + 0.25 + 0.1)
    expect(up!.angle).toBeCloseTo(0)
    // Facing right (turned a quarter), its bottom edge is still 0.25 back toward the parent's side edge (1).
    expect(right!.x).toBeCloseTo(1 + 0.25 + 0.1)
    expect(right!.angle).toBeCloseTo(Math.PI / 2)
  })

  it('starts a sprout on the parent\'s edge, not its middle', () => {
    const [up] = layout(EDGE, { copies: 4, shrink: 0.5, reach: 0.1, twist: 0 }, 1, 1e-4, 1000, wide)
    expect(up!.y).toBeCloseTo(0.5, 3)
    expect(up!.size).toBeCloseTo(0, 3)
  })
})

describe('Tree', () => {
  const TREE = shape('tree')

  it('grows a trunk straight up and branches fanned evenly either side, smaller toward the outside', () => {
    const children = layout(TREE, { copies: 5, shrink: 0.6, reach: 0.1, twist: 0 }, 1).slice(0, 5)
    const fan = treeFan(5)
    expect(children.map(({ angle }) => angle)).toEqual([-fan, -fan / 2, 0, fan / 2, fan].map((a) => expect.closeTo(a)))
    expect(children[2]!.size).toBeCloseTo(0.6)
    expect(children[0]!.size).toBeCloseTo(0.6 * 0.57)
    expect(children[0]!.x).toBeCloseTo(-children[4]!.x)
  })

  it('fans the default three at the tuned angle', () => {
    expect(treeFan(3)).toBeCloseTo(0.9)
  })
})

describe('Spiral', () => {
  const SPIRAL = shape('spiral')

  it('sends out one arm per copy, each facing out, then carries each arm on from its top edge', () => {
    const knobs = { copies: 4, shrink: 0.9, reach: 0.9, twist: 0.45 }
    const copies = layout(SPIRAL, knobs, 2)
    const firsts = copies.slice(4, 8)
    expect(firsts.map(({ angle }) => angle)).toEqual([0, Math.PI / 2, Math.PI, 1.5 * Math.PI].map((a) => expect.closeTo(a)))
    // The second copy of the up arm sits Reach further along it (scaled by its parent), turned Twist.
    const next = copies[0]!
    expect(next.x).toBeCloseTo(0)
    expect(next.y).toBeCloseTo(0.9 + 0.8 * 0.9)
    expect(next.angle).toBeCloseTo(0.45)
    expect(next.size).toBeCloseTo(0.8 * 0.9)
  })
})

describe('Reactive', () => {
  it('shows the logo alone in silence and at the recent average', () => {
    expect(reactiveTarget(0, 0, 0)).toBe(0)
    expect(reactiveTarget(1, 20, 40)).toBe(0)
    expect(reactiveTarget(20, 20, 40)).toBe(0)
  })

  it('opens fully only on a hit as big as the recent peak', () => {
    expect(reactiveTarget(40, 20, 40)).toBe(1)
    // Halfway from the average to the peak shows only about a fifth.
    expect(reactiveTarget(31, 20, 40)).toBeCloseTo(((31 - 21) / (40 - 21)) ** 2.5)
    expect(reactiveTarget(31, 20, 40)).toBeLessThan(0.3)
  })

  it('keeps the peak for a few seconds, easing back toward the average', () => {
    expect(followPeak(30, 45, 20, 16)).toBe(45)
    const later = followPeak(45, 20, 20, REACTIVE_PEAK_FALL_MS)
    expect(later).toBeCloseTo(20 + 25 * Math.exp(-1))
  })

  it('rises over a few hundredths of a second and falls back over a few tenths', () => {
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
      const result = cycleBeat(state, generations)
      state = result.state
      steps.push(state.step)
      if (result.next) nexts.push(beat)
    }
    return { steps, nexts }
  }

  it('grows a generation a beat all the way out, then pulls back a generation a beat to the logo alone', () => {
    const { steps, nexts } = run(8, 4)
    expect(steps).toEqual([1, 2, 3, 4, 3, 2, 1, 0])
    expect(nexts).toEqual([8])
  })

  it('goes as deep as the bloom does, a spiral arm included', () => {
    const { steps, nexts } = run(74, 37)
    expect(Math.max(...steps)).toBe(37)
    expect(nexts).toEqual([74])
  })

  it('turns at a bloom that has grown shallower since', () => {
    const out = cycleBeat({ step: 6, inward: false }, 4)
    expect(out.state).toEqual({ step: 4, inward: true })
    expect(cycleBeat({ step: 6, inward: true }, 4).state).toEqual({ step: 3, inward: true })
  })

  it('moves on to the next shape after the last, wrapping round', () => {
    expect(nextBloomShape(RING).key).toBe('edge')
    expect(nextBloomShape(shape('spiral'))).toBe(RING)
  })
})
