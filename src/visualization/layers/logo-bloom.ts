/**
 * The logo's Bloom types: the logo as an IFS. The logo is the root; every copy spawns smaller copies by its shape's rule, and each of
 * those spawns more, until the copies are too small to see or the Quality tier's cap is reached.
 *
 * Everything here is in the logo group's space with its aspect taken out: the root is centered on the origin with a height of 1, x right
 * and y up. Angles are radians clockwise, like the logo's bearing. A child's place turns with its parent, so every branch of the bloom is a
 * scaled, turned copy of the rule.
 *
 * Every shape reads the same four knobs (Copies, Shrink, Reach, Twist); picking a shape sets them to its own defaults.
 */

/** Copies smaller than this many pixels across are left out, with everything below them; they fade in over the next MIN_COPY_PX. */
export const MIN_COPY_PX = 3

/** The deepest a bloom goes, for shapes whose copies shrink slowly (a spiral arm). */
export const MAX_GENERATIONS = 64

/** The floats per copy in a layout: x, y, size, angle, alpha. */
export const BLOOM_STRIDE = 5

export type BloomKnobs = {
  copies: number
  shrink: number
  reach: number
  twist: number
}

/**
 * How far the logo's edge is from its middle in a direction (radians clockwise from up), in logo heights. Traced from the image's outer
 * hull (logo-hull.ts), so a wordmark's gaps between letters do not count as edge.
 */
export type Edge = (direction: number) => number

/** Before an image is traced: a circle half the logo's height out. */
export const ROUND_EDGE: Edge = () => 0.5

/**
 * One child of a copy, in the copy's own frame (its size 1, upright): where it sits, its size and turn against the parent, and the point
 * it sprouts from as it grows (the parent's middle, or a point on its edge).
 */
export type Sprout = { x: number; y: number; scale: number; turn: number; fromX: number; fromY: number }

export type BloomShapeKey = 'ring' | 'edge' | 'tree' | 'spiral'

export type BloomShape = {
  key: BloomShapeKey
  /** Name on the picker. */
  label: string
  /** Shown in the info strip, in plain words. */
  description: string
  /** The knobs picking this shape sets, so it starts from its best look. Presets keep whatever knobs they saved. */
  defaults: BloomKnobs
  /** The children of a copy of generation `generation` (the root is 0). */
  children: (knobs: BloomKnobs, generation: number, edge: Edge) => Sprout[]
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value))

/** Eases a growth step so a sprout starts and lands softly. */
export const easeGrowth = (t: number): number => {
  const x = clamp01(t)
  return x * x * (3 - 2 * x)
}

/** Whole copies, at least 1. Copies is a slider, so it can arrive fractional or out of range from a preset. */
export const childCount = (copies: number): number => Math.max(1, Math.round(copies))

const around = (count: number, k: number): number => (2 * Math.PI * k) / count

/** Copies evenly around the middle at Reach, each turned Twist further than its parent. */
const aroundTheMiddle = ({ copies, shrink, reach, twist }: BloomKnobs): Sprout[] => {
  const n = childCount(copies)
  return Array.from({ length: n }, (_, k) => {
    const direction = around(n, k)
    return { x: reach * Math.sin(direction), y: reach * Math.cos(direction), scale: shrink, turn: twist, fromX: 0, fromY: 0 }
  })
}

/**
 * A child grown out of the parent's edge in `direction`, facing that way (plus `twist`): it sprouts from the edge and lands `gap` past it,
 * its own edge facing back toward the parent.
 */
const offTheEdge = (edge: Edge, direction: number, scale: number, gap: number, twist: number): Sprout => {
  const parentEdge = edge(direction)
  const turn = direction + twist
  // The child's own edge toward the parent, measured in its turned frame.
  const childEdge = edge(direction + Math.PI - turn) * scale
  const distance = parentEdge + childEdge + gap
  return {
    x: distance * Math.sin(direction),
    y: distance * Math.cos(direction),
    scale,
    turn,
    fromX: parentEdge * Math.sin(direction),
    fromY: parentEdge * Math.cos(direction),
  }
}

/** How far a tree's branches fan out either side of its trunk, by how many copies there are. */
export const treeFan = (copies: number): number => Math.min(0.9 * (childCount(copies) - 1), 0.75 * Math.PI) / 2

// The outermost branches are this share of the trunk's size, the ones between in proportion to their angle.
const TREE_BRANCH_RATIO = 0.57

// A spiral arm's first copy, against the logo.
const SPIRAL_FIRST = 0.8

export const BLOOM_SHAPES: readonly BloomShape[] = [
  {
    key: 'ring',
    label: 'Ring',
    description: 'Copies all around the logo, and copies around each of those. At 3 copies it is a Sierpinski triangle.',
    defaults: { copies: 4, shrink: 0.5, reach: 1.05, twist: 0 },
    children: (knobs) => aroundTheMiddle(knobs),
  },
  {
    key: 'edge',
    label: 'Edge',
    description: 'Copies grow out of the logo\'s edge all around it, facing out, and out of theirs.',
    defaults: { copies: 5, shrink: 0.45, reach: 0.02, twist: 0 },
    children: ({ copies, shrink, reach, twist }, _generation, edge) => {
      const n = childCount(copies)
      return Array.from({ length: n }, (_, k) => offTheEdge(edge, around(n, k), shrink, reach, twist))
    },
  },
  {
    key: 'tree',
    label: 'Tree',
    description: 'A trunk grows up off the top edge with branches fanned either side, and each of those branches again.',
    defaults: { copies: 3, shrink: 0.6, reach: 0.12, twist: 0 },
    children: ({ copies, shrink, reach, twist }, _generation, edge) => {
      const n = childCount(copies)
      const fan = treeFan(n)
      return Array.from({ length: n }, (_, k) => {
        const direction = n === 1 ? 0 : -fan + (2 * fan * k) / (n - 1)
        const side = fan > 0 ? Math.abs(direction) / fan : 0
        return offTheEdge(edge, direction, shrink * (1 - (1 - TREE_BRANCH_RATIO) * side), reach, twist)
      })
    },
  },
  {
    key: 'spiral',
    label: 'Spiral',
    description: 'Arms leave the logo, and every copy sends the next one on, a little smaller and turned, so the arms curl into spirals.',
    defaults: { copies: 4, shrink: 0.9, reach: 0.9, twist: 0.45 },
    children: ({ copies, shrink, reach, twist }, generation, edge) => {
      if (generation === 0) {
        const n = childCount(copies)
        return Array.from({ length: n }, (_, k) => {
          const direction = around(n, k)
          return { x: reach * Math.sin(direction), y: reach * Math.cos(direction), scale: SPIRAL_FIRST, turn: direction, fromX: 0, fromY: 0 }
        })
      }
      // Each copy faces along its arm, so the next one carries on from its top edge.
      return [{ x: 0, y: reach, scale: shrink, turn: twist, fromX: 0, fromY: edge(0) }]
    },
  },
]

export const getBloomShape = (key: string): BloomShape | undefined => BLOOM_SHAPES.find((shape) => shape.key === key)

/**
 * How many generations below the root to draw: down to where every copy is under MIN_COPY_PX (with the root `rootPx` across), and short of
 * any generation that would take the count past `cap`. Whole generations only, so the bloom stays symmetric. Sizes alone decide it, so
 * it is cheap and the same however far the bloom has grown.
 */
export const bloomGenerations = (shape: BloomShape, knobs: BloomKnobs, edge: Edge, rootPx: number, cap: number): number => {
  let sizes = [1]
  let total = 1
  let generations = 0
  while (generations < MAX_GENERATIONS) {
    const scales = shape.children(knobs, generations, edge).map(({ scale }) => Math.abs(scale))
    const next: number[] = []
    sizes.forEach((size) => scales.forEach((scale) => {
      if (size * scale * rootPx >= MIN_COPY_PX) next.push(size * scale)
    }))
    if (next.length === 0 || total + next.length > cap) break
    total += next.length
    sizes = next
    generations++
  }
  return generations
}

type Placed = { x: number; y: number; size: number; full: number; angle: number }

/**
 * Lays the bloom out into `out` (stride BLOOM_STRIDE), deepest generation first so bigger copies draw over smaller ones, the root last.
 * `grown` is how many generations have grown (fractional while one is sprouting; `generations` or more for the whole bloom): generation g
 * sprouts while `grown` runs from g - 1 to g, from its sprout point out to its place, scaling up. A copy under MIN_COPY_PX at full size is
 * left out with everything below it, and one just over it fades in, so changing Size never pops a copy in or out. Returns the count.
 */
export const layoutBloom = (
  shape: BloomShape,
  knobs: BloomKnobs,
  edge: Edge,
  generations: number,
  grown: number,
  rootPx: number,
  out: Float32Array,
): number => {
  const levels: Placed[][] = [[{ x: 0, y: 0, size: 1, full: 1, angle: 0 }]]
  for (let g = 1; g <= generations; g++) {
    const growth = easeGrowth(grown - (g - 1))
    if (growth <= 0) break
    const sprouts = shape.children(knobs, g - 1, edge)
    const level: Placed[] = []
    levels[g - 1]!.forEach((parent) => {
      const cos = Math.cos(parent.angle)
      const sin = Math.sin(parent.angle)
      sprouts.forEach(({ x, y, scale, turn, fromX, fromY }) => {
        const full = parent.full * Math.abs(scale)
        if (full * rootPx < MIN_COPY_PX) return
        // From the sprout point toward the place, in the parent's frame, then into the bloom's (clockwise turn, y up).
        const lx = fromX + (x - fromX) * growth
        const ly = fromY + (y - fromY) * growth
        level.push({
          x: parent.x + parent.size * (lx * cos + ly * sin),
          y: parent.y + parent.size * (-lx * sin + ly * cos),
          size: parent.size * scale * growth,
          full,
          angle: parent.angle + turn * growth,
        })
      })
    })
    if (level.length === 0) break
    levels.push(level)
  }
  let written = 0
  for (let g = levels.length - 1; g >= 0; g--) {
    levels[g]!.forEach(({ x, y, size, full, angle }) => {
      const o = written * BLOOM_STRIDE
      out[o] = x
      out[o + 1] = y
      out[o + 2] = size
      out[o + 3] = angle
      out[o + 4] = g === 0 ? 1 : clamp01((full * rootPx - MIN_COPY_PX) / MIN_COPY_PX)
      written++
    })
  }
  return written
}

/**
 * Reactive, the motion a Bloom shape has unless Cycle is on: how much of the bloom shows, 0 (the logo alone) to 1 (every generation), from
 * how far the music right now stands above its recent average, against how far its recent peak did. The average shows the logo alone, an
 * ordinary hit a generation or two, and only a hit as big as the biggest of the last ten seconds or so the whole bloom; the share is raised to the power 2.5, so
 * the bloom spends most of its time small and opens fully only on the big hits. It rises at once, since a hit is loud for only a frame or two, and falls back
 * over a few tenths. Silence is the logo alone however long it lasts, and the level means the same at any volume.
 */
export const REACTIVE_FLOOR = 3 // below this energy (of 128) counts as silence, so a quiet room's hum shows nothing
export const REACTIVE_HEADROOM = 1.05 // energy must clear the average by this much to show anything
export const REACTIVE_PEAK_FALL_MS = 10_000 // the recent peak eases back toward the average over this long, a phrase or so
export const REACTIVE_CURVE = 2.5 // the share above the average is raised to this power
export const REACTIVE_RISE_MS = 8
export const REACTIVE_FALL_MS = 300

/** The recent peak: jumps up to a louder moment at once, and eases back toward the average over REACTIVE_PEAK_FALL_MS. */
export const followPeak = (peak: number, energy: number, energyAverage: number, deltaMs: number): number => {
  if (energy >= peak) return energy
  return energyAverage + (peak - energyAverage) * Math.exp(-Math.max(0, deltaMs) / REACTIVE_PEAK_FALL_MS)
}

export const reactiveTarget = (energy: number, energyAverage: number, peak: number): number => {
  if (energy < REACTIVE_FLOOR) return 0
  const base = Math.max(REACTIVE_FLOOR, energyAverage * REACTIVE_HEADROOM)
  const span = peak - base
  if (span <= 0) return 0
  return Math.pow(clamp01((energy - base) / span), REACTIVE_CURVE)
}

/** Eases `level` toward `target` over `deltaMs`: up over riseMs, down over fallMs (each the time to cover about two thirds of the way). */
export const follow = (level: number, target: number, deltaMs: number, riseMs: number, fallMs: number): number => {
  const ms = target >= level ? riseMs : fallMs
  return target + (level - target) * Math.exp(-Math.max(0, deltaMs) / ms)
}

export const followReactive = (level: number, target: number, deltaMs: number): number =>
  follow(level, target, deltaMs, REACTIVE_RISE_MS, REACTIVE_FALL_MS)

/**
 * Cycle, the motion a Bloom shape has with Cycle on: every beat grows the bloom one generation further out, until it is fully grown,
 * then every beat pulls one generation back in, until it is the logo alone; then the next shape (BLOOM_SHAPES order, from the one picked)
 * grows out the same way. With no beat it holds where it is.
 */
export const CYCLE_STEP_MS = 90 // how quickly each step eases into place

/** Cycle's place: `step` generations out (0 is the logo alone), and whether it is pulling back in. */
export type CycleState = { step: number; inward: boolean }

export const CYCLE_START: CycleState = { step: 0, inward: false }

/**
 * One beat of Cycle for a bloom `generations` deep: a generation further out or back in, turning at full growth and at the logo alone.
 * `next` is true on the beat that brings it back to the logo alone, when the next shape takes over. A bloom that has grown shallower
 * since (a smaller Size) turns at its new depth.
 */
export const cycleBeat = ({ step, inward }: CycleState, generations: number): { state: CycleState; next: boolean } => {
  const deepest = Math.max(1, generations)
  if (!inward && step + 1 < deepest) return { state: { step: step + 1, inward: false }, next: false }
  if (!inward) return { state: { step: deepest, inward: true }, next: false }
  const back = Math.min(step, deepest) - 1
  if (back <= 0) return { state: { step: 0, inward: false }, next: true }
  return { state: { step: back, inward: true }, next: false }
}

/** The shape after `shape` in BLOOM_SHAPES, wrapping round. */
export const nextBloomShape = (shape: BloomShape): BloomShape =>
  BLOOM_SHAPES[(BLOOM_SHAPES.indexOf(shape) + 1) % BLOOM_SHAPES.length] ?? shape
