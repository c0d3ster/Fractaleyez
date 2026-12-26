/**
 * The logo's Bloom types: the logo as an IFS. The logo is the root; every copy spawns smaller copies by its shape's rule, and each of
 * those spawns more, until the copies are too small to see or the Quality tier's cap is reached.
 *
 * Everything here is in the logo group's space with its aspect taken out: the root is centered on the origin with a height of 1, x right
 * and y up. Angles are radians clockwise, like the logo's bearing. A child's place turns with its parent, so every branch of the bloom is a
 * scaled, turned copy of the rule.
 *
 * Every shape reads the same four knobs (Copies, Shrink, Reach, Twist), each meaning about the same on all of them, and they stay as set
 * when the shape changes. Reach is in parent sizes from the parent's middle, scaled per shape so the shared default sits where each looks
 * its best (RING_REACH and the others); the edge shapes grow off the edge, so their gap past it is Reach - 1. Spiral steps along its arms, and Tree up its trunk, by a gentler shrink taken from Shrink; Spiral curls by SPIRAL_CURL plus
 * Twist; Tree keeps its trunk and grows its branches in pairs.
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
  /** Radians. The Twist slider is in degrees; bloomKnobs converts. */
  twist: number
}

/** The knobs from the logo config's sliders, Twist given in degrees. */
export const bloomKnobs = (copies: number, shrink: number, reach: number, twistDegrees: number): BloomKnobs =>
  ({ copies, shrink, reach, twist: (twistDegrees * Math.PI) / 180 })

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
const aroundTheMiddle = ({ copies, shrink, reach, twist }: BloomKnobs, reachScale = 1): Sprout[] => {
  const n = childCount(copies)
  return Array.from({ length: n }, (_, k) => {
    const direction = around(n, k)
    const distance = reach * reachScale
    return { x: distance * Math.sin(direction), y: distance * Math.cos(direction), scale: shrink, turn: twist, fromX: 0, fromY: 0 }
  })
}

// Each shape's Reach against the slider, so the shared default (1.05) lands where each looks its best: Ring and Spiral sit closer (0.75),
// Tree further out (1.25, a quarter past the edge), Edge as set.
export const RING_REACH = 0.75 / 1.05
export const SPIRAL_REACH = 0.75 / 1.05
export const TREE_REACH = 1.25 / 1.05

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

/** The gap past the parent's edge for the edge shapes: Reach measures from the parent's middle, and the edge is about a logo size out. */
export const edgeGap = (reach: number): number => Math.max(-0.3, reach - 1)

/** A tree's branches: the trunk and Copies - 1 more, rounded to whole pairs so the tree stays symmetric (4 copies grow 5). */
export const treeBranches = (copies: number): number => 1 + 2 * Math.round((childCount(copies) - 1) / 2)

/** How far a tree's branches fan out either side of its trunk, by how many branches there are. */
export const treeFan = (copies: number): number => Math.min(0.9 * (treeBranches(copies) - 1), 0.75 * Math.PI) / 2

// The outermost branches are this share of the trunk's size, the ones between in proportion to their angle.
const TREE_BRANCH_RATIO = 0.57
// The trunk shrinks by Shrink to this power, so the shared 0.5 gives the 0.6 trunk the tree looks its best at.
export const TREE_TRUNK_POWER = 0.74
export const treeTrunk = (shrink: number): number => Math.pow(Math.max(0.01, Math.abs(shrink)), TREE_TRUNK_POWER)

// A spiral arm's first copy, against the logo.
const SPIRAL_FIRST = 0.8
// A spiral's curl at Twist 0 (about 26 degrees a copy), so it is a spiral whatever the other shapes' Twist; Twist -26 unwinds it straight.
export const SPIRAL_CURL = 0.45
// Each step along an arm shrinks by Shrink to this power, so Shrink 0.5 (where the other shapes look their best) gives long arms (0.9 a
// step).
export const SPIRAL_STEP_POWER = 0.15
export const spiralStep = (shrink: number): number => Math.pow(Math.max(0.01, Math.abs(shrink)), SPIRAL_STEP_POWER)

export const BLOOM_SHAPES: readonly BloomShape[] = [
  {
    key: 'ring',
    label: 'Ring',
    description: 'Copies all around the logo, and copies around each of those. At 3 copies it is a Sierpinski triangle.',
    children: (knobs) => aroundTheMiddle(knobs, RING_REACH),
  },
  {
    key: 'edge',
    label: 'Edge',
    description: 'Copies grow out of the logo\'s edge all around it, facing out, and out of theirs.',
    children: ({ copies, shrink, reach, twist }, _generation, edge) => {
      const n = childCount(copies)
      return Array.from({ length: n }, (_, k) => offTheEdge(edge, around(n, k), shrink, edgeGap(reach), twist))
    },
  },
  {
    key: 'tree',
    label: 'Tree',
    description: 'A trunk grows up off the top edge with branches fanned either side, and each of those branches again.',
    children: ({ copies, shrink, reach, twist }, _generation, edge) => {
      const n = treeBranches(copies)
      const fan = treeFan(copies)
      const trunk = treeTrunk(shrink)
      return Array.from({ length: n }, (_, k) => {
        const direction = n === 1 ? 0 : -fan + (2 * fan * k) / (n - 1)
        const side = fan > 0 ? Math.abs(direction) / fan : 0
        return offTheEdge(edge, direction, trunk * (1 - (1 - TREE_BRANCH_RATIO) * side), edgeGap(reach * TREE_REACH), twist)
      })
    },
  },
  {
    key: 'spiral',
    label: 'Spiral',
    description: 'Arms leave the logo, and every copy sends the next one on, a little smaller and turned, so the arms curl into spirals.',
    children: ({ copies, shrink, reach, twist }, generation, edge) => {
      const distance = reach * SPIRAL_REACH
      if (generation === 0) {
        const n = childCount(copies)
        return Array.from({ length: n }, (_, k) => {
          const direction = around(n, k)
          return { x: distance * Math.sin(direction), y: distance * Math.cos(direction), scale: SPIRAL_FIRST, turn: direction, fromX: 0, fromY: 0 }
        })
      }
      // Each copy faces along its arm, so the next one carries on from its top edge.
      return [{ x: 0, y: distance, scale: spiralStep(shrink), turn: SPIRAL_CURL + twist, fromX: 0, fromY: edge(0) }]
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

/**
 * How deep a bloom goes and the root's size its copies are left out by. `steadyPx` is the logo at its stored Size, which is what the
 * depth is picked from: the Third eye sizes the logo (`rootPx`) to a head that keeps changing, and a depth picked from that would pop
 * whole generations in and out. A smaller root leaves out and fades copies one by one. A larger one draws no more than the stored size
 * would, so the cap holds. With the Third eye away both are the same.
 */
export const bloomDepth = (
  shape: BloomShape,
  knobs: BloomKnobs,
  edge: Edge,
  rootPx: number,
  steadyPx: number,
  cap: number,
): { generations: number; drawPx: number } => ({
  generations: bloomGenerations(shape, knobs, edge, steadyPx, cap),
  drawPx: Math.min(rootPx, steadyPx),
})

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
 * Reactive, the motion a Bloom shape has unless Cycle is on. It moves only on detected beats, so with no music, or only a room's noise,
 * the logo stays alone whatever the level. Each beat springs the bloom out by the hit's strength: at least REACTIVE_MIN_HIT of it for any
 * beat, all of it only for a hit as far above the recent average as the biggest of the last ten seconds or so (the share is raised to the
 * power 2.5, so ordinary hits stay small). The bloom then falls back with the beat, so it opens on the hit and settles between hits. The
 * level means the same at any volume.
 */
export const REACTIVE_MIN_HIT = 0.25 // the least of the bloom a detected beat shows
export const REACTIVE_HEADROOM = 1.05 // the hit's energy must clear the average by this much to count above the least
export const REACTIVE_MIN_SPAN = 0.35 // the span from the average to the peak counts as at least this share of the average
export const REACTIVE_PEAK_FALL_MS = 10_000 // the recent peak eases back toward the average over this long, a phrase or so
export const REACTIVE_CURVE = 2.5 // the share above the average is raised to this power
export const REACTIVE_RISE_MS = 8
export const REACTIVE_FALL_MS = 300

/** The recent peak: jumps up to a louder moment at once, and eases back toward the average over REACTIVE_PEAK_FALL_MS. */
export const followPeak = (peak: number, energy: number, energyAverage: number, deltaMs: number): number => {
  if (energy >= peak) return energy
  return energyAverage + (peak - energyAverage) * Math.exp(-Math.max(0, deltaMs) / REACTIVE_PEAK_FALL_MS)
}

/** How much of the bloom a beat that hit at `energy` shows, REACTIVE_MIN_HIT to 1, against the recent average and peak. */
export const hitStrength = (energy: number, energyAverage: number, peak: number): number => {
  const base = energyAverage * REACTIVE_HEADROOM
  const span = Math.max(peak - base, energyAverage * REACTIVE_MIN_SPAN, 1e-6)
  const share = Math.pow(clamp01((energy - base) / span), REACTIVE_CURVE)
  return REACTIVE_MIN_HIT + (1 - REACTIVE_MIN_HIT) * share
}

/** Reactive's target: the last beat's strength, falling with it (`beatValue` runs from 1 on the hit to 0); 0 with no beat. */
export const reactiveTarget = (strength: number, beatValue: number): number => clamp01(strength * Math.max(0, beatValue))

/** Eases `level` toward `target` over `deltaMs`: up over riseMs, down over fallMs (each the time to cover about two thirds of the way). */
export const follow = (level: number, target: number, deltaMs: number, riseMs: number, fallMs: number): number => {
  const ms = target >= level ? riseMs : fallMs
  return target + (level - target) * Math.exp(-Math.max(0, deltaMs) / ms)
}

export const followReactive = (level: number, target: number, deltaMs: number): number =>
  follow(level, target, deltaMs, REACTIVE_RISE_MS, REACTIVE_FALL_MS)

/**
 * Cycle, the motion a Bloom shape has with Cycle on: every beat grows the bloom a step further out, until it is fully grown, then every
 * beat pulls it a step back in, until it is the logo alone, then out again. A shallow bloom steps a generation a beat; a deep one (a spiral)
 * moves several, so every shape takes at most CYCLE_MAX_STEPS beats each way. With no beat it holds where it is.
 */
export const CYCLE_STEP_MS = 90 // how quickly each step eases into place
// The most beats a Cycle takes each way: a deeper bloom (a long spiral arm) moves several generations a beat, so every shape cycles at
// about the same pace.
export const CYCLE_MAX_STEPS = 6

/** How many beats a Cycle takes each way for a bloom `generations` deep. */
export const cycleSteps = (generations: number): number => Math.max(1, Math.min(CYCLE_MAX_STEPS, Math.round(generations)))

// A deep bloom's steps grow along this power: the first beats add a copy or two per arm, the later ones (smaller copies) many more.
export const CYCLE_CURVE = 1.5

/**
 * The generations a Cycle step shows. A shallow bloom shows a generation per step; a deep one (a spiral, more generations than steps)
 * starts small and grows, at least a generation a step: 37 generations go about 2.5, 7, 13, 20, 28, 37.
 */
export const cycleGenerations = (step: number, generations: number): number => {
  const steps = cycleSteps(generations)
  const at = Math.min(steps, Math.max(0, step))
  if (generations <= steps) return Math.min(generations, at)
  return Math.min(generations, Math.max(at, generations * Math.pow(at / steps, CYCLE_CURVE)))
}

/** Cycle's place: `step` generations out (0 is the logo alone), and whether it is pulling back in. */
export type CycleState = { step: number; inward: boolean }

export const CYCLE_START: CycleState = { step: 0, inward: false }

/**
 * One beat of Cycle for a bloom `generations` deep: a step further out or back in (cycleSteps of them each way), turning at full growth
 * and at the logo alone. A bloom that has grown shallower since (a smaller Size) turns at its new depth.
 */
export const cycleBeat = ({ step, inward }: CycleState, generations: number): CycleState => {
  const deepest = cycleSteps(generations)
  if (!inward) return step + 1 < deepest ? { step: step + 1, inward: false } : { step: deepest, inward: true }
  const back = Math.min(step, deepest) - 1
  return back <= 0 ? { step: 0, inward: false } : { step: back, inward: true }
}
