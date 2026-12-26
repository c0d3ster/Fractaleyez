import { orbitConfig } from '../../config/orbit.config'
import type { OrbitParams, OrbitType } from './orbit-type'

/** The box one layer's orbit covers. */
export type OrbitBounds = { xMin: number; xMax: number; yMin: number; yMax: number }

/** How close a layer's box must be to the others', as a share of the larger side, to count as the same shape. */
export const AGREE_SHARE = 0.02

/** How many new seeds a layer that drew a different shape gets before it keeps its first one. */
export const RESEED_TRIES = 8

/** Below this many particles a layer is a handful of sprites, not a drawn figure, and it is placed exactly as it always was. */
export const FIGURE_POINTS = 500

/** The finest grid a layer's figure is read on when looking for its missing part (see `completeLayer`). */
export const FILL_GRID_MAX = 128

/** 2^32 / the golden ratio: `i` times this, read as a signed 32-bit number, is negative for about every other `i`, never in a short cycle. */
const GOLDEN_HASH = 0x9e3779b9

/** One hop of the attractor from (x, y); returns the new x and leaves the new y to the caller (`a - x`). */
const hop = ({ b, c, d, e }: OrbitParams, x: number, y: number): number => {
  const z = d + Math.sqrt(Math.sqrt(Math.abs(b * x - c)))
  if (x > 0) return y - z + e
  if (x === 0) return y + e
  return y + z + e
}

/** A layer's seed: layer 0 starts on the origin, each later one a little further out, at random. */
const seedOf = (layer: number): number => layer * 0.005 * (1 - Math.random())

const median = (values: number[]): number => {
  const sorted = [...values].sort((first, second) => first - second)
  const half = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2
}

/** Fills `points` (x, y pairs from `offset`) with the orbit of `count` hops from (x, y) and returns the box it covers. */
const traceLayer = (params: OrbitParams, x: number, y: number, count: number, points: Float64Array, offset: number): OrbitBounds => {
  let xMin = Infinity; let xMax = -Infinity; let yMin = Infinity; let yMax = -Infinity
  for (let i = 0; i < count; i++) {
    const next = hop(params, x, y)
    y = params.a - x
    x = next
    points[offset + i * 2] = x
    points[offset + i * 2 + 1] = y
    if (x < xMin) xMin = x
    if (x > xMax) xMax = x
    if (y < yMin) yMin = y
    if (y > yMax) yMax = y
  }
  return { xMin, xMax, yMin, yMax }
}

/** The box an orbit of `count` hops from (x, y) covers, or undefined as soon as a point leaves `within` by more than `slack`. */
const boundsWithin = (params: OrbitParams, x: number, y: number, count: number, within: OrbitBounds, slack: number): OrbitBounds | undefined => {
  let xMin = Infinity; let xMax = -Infinity; let yMin = Infinity; let yMax = -Infinity
  for (let i = 0; i < count; i++) {
    const next = hop(params, x, y)
    y = params.a - x
    x = next
    if (x < within.xMin - slack || x > within.xMax + slack || y < within.yMin - slack || y > within.yMax + slack) return undefined
    if (x < xMin) xMin = x
    if (x > xMax) xMax = x
    if (y < yMin) yMin = y
    if (y > yMax) yMax = y
  }
  return { xMin, xMax, yMin, yMax }
}

const agrees = (bounds: OrbitBounds, shared: OrbitBounds, slack: number): boolean =>
  Math.abs(bounds.xMin - shared.xMin) <= slack
  && Math.abs(bounds.xMax - shared.xMax) <= slack
  && Math.abs(bounds.yMin - shared.yMin) <= slack
  && Math.abs(bounds.yMax - shared.yMax) <= slack

/**
 * The box most layers share, or undefined when they don't share one. Hopalong's plane is split into separate orbits: with settings that
 * draw clean curves (rings, chains of circles), two seeds a hair apart can land on different ones, so a few layers draw another figure than
 * the rest. When at least three in four of the layers after the first cover the same box (two of them, when there are only three), that box
 * is the picture. A chaotic setting has its layers wander their own way (that spread is its look), there is no shared box, and nothing is
 * reseeded.
 */
export const sharedBounds = (layerBounds: readonly OrbitBounds[]): { bounds: OrbitBounds; slack: number } | undefined => {
  const seeded = layerBounds.slice(1)
  if (seeded.length < 3) return undefined
  const bounds: OrbitBounds = {
    xMin: median(seeded.map((layer) => layer.xMin)),
    xMax: median(seeded.map((layer) => layer.xMax)),
    yMin: median(seeded.map((layer) => layer.yMin)),
    yMax: median(seeded.map((layer) => layer.yMax)),
  }
  const slack = AGREE_SHARE * Math.max(bounds.xMax - bounds.xMin, bounds.yMax - bounds.yMin)
  const agreeing = seeded.filter((layer) => agrees(layer, bounds, slack)).length
  // Three in four of three layers would be all of them, and a stray one could never be told apart.
  const needed = Math.min(Math.ceil(seeded.length * 3 / 4), seeded.length - 1)
  return agreeing >= needed ? { bounds, slack } : undefined
}

let scratch = new Float64Array(0)

/**
 * Places every layer's orbit in the scratch buffer (layer after layer, x, y pairs) and returns the seeds they started from. The seeds
 * start as they always did (the same random draws in the same order); then a layer whose orbit covers a different box than most gets new
 * seeds until it draws the shared shape, so every layer forms the same figure and the fit to the screen no longer depends on which layers
 * strayed. A new seed is drawn from the range of a layer that already draws it, the widest first: the stray layer's own range can lie
 * wholly on a neighbouring orbit. Layer 0 always starts on the origin and is left alone, and so is a layer of only a few sprites.
 */
const placeLayers = (params: OrbitParams, layers: number, particlesPerLayer: number): { seeds: [number, number][]; points: Float64Array } => {
  const stride = particlesPerLayer * 2
  if (scratch.length < layers * stride) scratch = new Float64Array(layers * stride)
  const points = scratch
  const seeds: [number, number][] = []
  for (let s = 0; s < layers; s++) seeds.push([seedOf(s), seedOf(s)])
  const layerBounds = seeds.map(([x, y], s) => traceLayer(params, x, y, particlesPerLayer, points, s * stride))
  if (layers < 4 || particlesPerLayer < FIGURE_POINTS) return { seeds, points }

  const shared = sharedBounds(layerBounds)
  if (!shared) return { seeds, points }

  const donors: number[] = []
  for (let s = layers - 1; s > 0; s--) if (agrees(layerBounds[s]!, shared.bounds, shared.slack)) donors.push(s)

  for (let s = 1; s < layers; s++) {
    if (agrees(layerBounds[s]!, shared.bounds, shared.slack)) continue
    for (let attempt = 0; attempt < RESEED_TRIES; attempt++) {
      const donor = donors[attempt % donors.length]!
      const x = seedOf(donor)
      const y = seedOf(donor)
      const bounds = boundsWithin(params, x, y, particlesPerLayer, shared.bounds, shared.slack)
      if (bounds && agrees(bounds, shared.bounds, shared.slack)) {
        seeds[s] = [x, y]
        traceLayer(params, x, y, particlesPerLayer, points, s * stride)
        break
      }
    }
  }
  return { seeds, points }
}

/** Every layer's seed, after the layers that strayed from the shared figure were given new ones (see `placeLayers`). */
export const layerSeeds = (params: OrbitParams, layers: number, particlesPerLayer: number): [number, number][] =>
  placeLayers(params, layers, particlesPerLayer).seeds

/**
 * The point the figure turns around: the fixed point of the hop on the right of the flip line, where x = y - z + e and y = a - x.
 * Undefined when the right-hand rule already overshoots at the line (very small Radius and Drift): any such point right of the line then
 * pushes the orbit away instead of turning it.
 * Found by halving an interval, since hopping towards it does not settle where b * x comes close to c.
 */
export const turnCentre = ({ a, b, c, d, e }: OrbitParams): [number, number] | undefined => {
  const reach = a + e - d
  // Below zero short of the fixed point, above it past the point.
  const past = (at: number): number => 2 * at + Math.sqrt(Math.sqrt(Math.abs(b * at - c))) - reach
  if (!(past(0) < 0)) return undefined
  let low = 0
  let high = reach / 2
  // `past` can cross zero three times: it rises to a peak just short of b * x = c, falls, then rises again. The first crossing is the one.
  const peak = b > 0 ? (c - (b / 8) ** (4 / 3)) / b : 0
  if (peak > 0 && peak < high && past(peak) >= 0) high = peak
  for (let i = 0; i < 50; i++) {
    const middle = (low + high) / 2
    if (past(middle) < 0) low = middle
    else high = middle
  }
  const x = (low + high) / 2
  return [x, a - x]
}

/** How many cells a side the grid has for a layer of `count` particles: coarse for a sparse layer, fine for a dense one. */
export const fillGrid = (count: number): number => Math.max(8, Math.min(FILL_GRID_MAX, 2 * Math.ceil(Math.sqrt(count))))

const drawn = new Uint8Array(FILL_GRID_MAX * FILL_GRID_MAX)
let cells = new Int32Array(0)

/**
 * Draws the half of the figure the attractor leaves out. A balanced Hopalong mirrors across both diagonals, but the rule flips at x = 0,
 * which does not pass through the point the orbit turns around, so one mirror is lost: the figure comes out with a part missing at one
 * end of the mirror it kept (three circles of four, seven of a ring of eight). The lost part is where the half-turn image of the figure
 * around that point falls on empty space. So about half of the particles, spread evenly along the orbit, are looked at, and each one
 * whose image lands where the layer has drawn nothing is placed at its image. Parts that already have their partner stay exactly as
 * they were, and a figure that is whole is not changed at all.
 *
 * `points` holds the layer's orbit as x, y pairs from `offset` and is rewritten in place.
 */
export const completeLayer = (points: Float64Array, count: number, centre: [number, number], offset = 0): void => {
  if (count < 2) return
  let xMin = Infinity; let xMax = -Infinity; let yMin = Infinity; let yMax = -Infinity
  for (let i = 0; i < count; i++) {
    const x = points[offset + i * 2]!
    const y = points[offset + i * 2 + 1]!
    if (x < xMin) xMin = x
    if (x > xMax) xMax = x
    if (y < yMin) yMin = y
    if (y > yMax) yMax = y
  }
  const centreX = centre[0]
  const centreY = centre[1]
  // A square around the centre that holds the figure and its image, so a cell's image is the cell opposite.
  const reach = Math.max(centreX - xMin, xMax - centreX, centreY - yMin, yMax - centreY)
  if (!(reach > 0) || !Number.isFinite(reach)) return

  const grid = fillGrid(count)
  const last = grid - 1
  const perUnit = grid / (2 * reach)
  const left = centreX - reach
  const bottom = centreY - reach
  if (cells.length < count) cells = new Int32Array(count)
  drawn.fill(0, 0, grid * grid)
  for (let i = 0; i < count; i++) {
    const column = Math.min(last, Math.floor((points[offset + i * 2]! - left) * perUnit))
    const row = Math.min(last, Math.floor((points[offset + i * 2 + 1]! - bottom) * perUnit))
    const cell = row * grid + column
    cells[i] = cell
    drawn[cell] = 1
  }
  for (let i = 0; i < count; i++) {
    // Every other particle or so, on the golden sequence, which never falls in step with the orbit's own hopping between its parts.
    if (Math.imul(i, GOLDEN_HASH) >= 0) continue
    const cell = cells[i]!
    const row = last - Math.floor(cell / grid)
    const column = last - (cell % grid)
    // The image's cell counts as drawn when the layer has a particle in it or in a cell next to it.
    let taken = drawn[row * grid + column] === 1
    for (let dy = -1; dy <= 1 && !taken; dy++) {
      const y = row + dy
      if (y < 0 || y > last) continue
      for (let dx = -1; dx <= 1; dx++) {
        const x = column + dx
        if (x >= 0 && x <= last && drawn[y * grid + x] === 1) {
          taken = true
          break
        }
      }
    }
    if (taken) continue
    points[offset + i * 2] = 2 * centreX - points[offset + i * 2]!
    points[offset + i * 2 + 1] = 2 * centreY - points[offset + i * 2 + 1]!
  }
}

/**
 * Barry Martin's Hopalong attractor, the orbit layer's original look (the algorithm in Iacopo Sassarini's version, with a fourth-root
 * term): one point hops around the plane and every hop is a particle. Each layer starts from its own slightly random seed, picked so the
 * layers draw the same figure when the setting has one (`placeLayers`), and draws the part of the figure the attractor leaves out
 * (`completeLayer`). A layer of only a few sprites (under FIGURE_POINTS) is placed exactly as it always was.
 */
export const hopalongType: OrbitType = {
  key: 'hopalong',
  label: 'Hopalong',
  description: 'Barry Martin’s Hopalong attractor: one point hopping around the plane, leaving arms and petals behind it.',
  knobs: {},
  defaults: { a: orbitConfig.A_DEFAULT, b: orbitConfig.B_DEFAULT, c: orbitConfig.C_DEFAULT, d: orbitConfig.D_DEFAULT, e: orbitConfig.E_DEFAULT },
  generate: (params, layers, particlesPerLayer, write) => {
    const { points } = placeLayers(params, layers, particlesPerLayer)
    // With no point to turn about there is no image to draw: turning about anything else draws a ghost of the figure.
    const centre = particlesPerLayer >= FIGURE_POINTS ? turnCentre(params) : undefined
    const stride = particlesPerLayer * 2
    for (let s = 0; s < layers; s++) {
      const offset = s * stride
      if (centre) completeLayer(points, particlesPerLayer, centre, offset)
      for (let i = 0; i < particlesPerLayer; i++) write(s, i, points[offset + i * 2]!, points[offset + i * 2 + 1]!)
    }
  },
}
