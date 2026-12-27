/* eslint-disable no-bitwise -- the fill reads its grid as bits, a row of cells to a few words */
import { orbitConfig } from '../../config/orbit.config'
import type { OrbitParams, OrbitType } from './orbit-type'

/** The box one layer's orbit covers. */
export type OrbitBounds = { xMin: number; xMax: number; yMin: number; yMax: number }

/** How close a layer's box must be to the others', as a share of the larger side, to count as the same shape. */
export const AGREE_SHARE = 0.02

/** How many stretches of the other layers' orbits are tried for the layers that drew a different shape, before those keep their own. */
export const RESEED_TRIES = 8

/**
 * Below this many particles a layer is a handful of sprites, not a drawn figure: its seed is left as it falls, and its missing half is
 * found on the finest grid, since two sprites only pair up when one sits on the other's image.
 */
export const FIGURE_POINTS = 500

/** The finest grid a layer's figure is read on when looking for its missing part (see `completeLayer`). */
export const FILL_GRID_MAX = 128

/** 2^32 / the golden ratio: `k` times this, read as a signed 32-bit number, is negative for about every other `k`, never in a short cycle. */
const GOLDEN_HASH = 0x9e3779b9

/** A layer's seed: layer 0 starts on the origin, each later one a little further out, at random. */
const seedOf = (layer: number): number => layer * 0.005 * (1 - Math.random())

const median = (values: number[]): number => {
  const sorted = [...values].sort((first, second) => first - second)
  const half = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2
}

/**
 * Fills `points` (x, y pairs from `offset`) with the orbit of `count` hops from (x, y) and returns the box it covers. One hop: with
 * z = d + the fourth root of |b * x - c|, x becomes y - z + e right of the flip line (x > 0), y + z + e left of it and y + e on it, and
 * y becomes a - x.
 */
const traceLayer = (params: OrbitParams, x: number, y: number, count: number, points: Float64Array, offset: number): OrbitBounds => {
  const { a, b, c, d, e } = params
  let xMin = Infinity; let xMax = -Infinity; let yMin = Infinity; let yMax = -Infinity
  const end = offset + count * 2
  for (let at = offset; at < end; at += 2) {
    const z = d + Math.sqrt(Math.sqrt(Math.abs(b * x - c)))
    const next = x > 0 ? y - z + e : x === 0 ? y + e : y + z + e
    y = a - x
    x = next
    points[at] = x
    points[at + 1] = y
    if (x < xMin) xMin = x
    if (x > xMax) xMax = x
    if (y < yMin) yMin = y
    if (y > yMax) yMax = y
  }
  return { xMin, xMax, yMin, yMax }
}

/**
 * `traceLayer` for four orbits at once, from `seeds[first]` on, into four stretches of `points` one after the other from `offset`. One orbit is a chain where every hop
 * waits for the one before it (two square roots each), so a single orbit can't go faster; four chains side by side don't wait for each
 * other and the processor runs them together. Every point is the same number `traceLayer` gives, to the last bit.
 */
const traceFour = (
  params: OrbitParams,
  seeds: readonly [number, number][],
  first: number,
  count: number,
  points: Float64Array,
  offset: number,
  stride: number,
  bounds: OrbitBounds[],
): void => {
  const { a, b, c, d, e } = params
  let x0 = seeds[first]![0]; let y0 = seeds[first]![1]
  let x1 = seeds[first + 1]![0]; let y1 = seeds[first + 1]![1]
  let x2 = seeds[first + 2]![0]; let y2 = seeds[first + 2]![1]
  let x3 = seeds[first + 3]![0]; let y3 = seeds[first + 3]![1]
  let xMin0 = Infinity; let xMax0 = -Infinity; let yMin0 = Infinity; let yMax0 = -Infinity
  let xMin1 = Infinity; let xMax1 = -Infinity; let yMin1 = Infinity; let yMax1 = -Infinity
  let xMin2 = Infinity; let xMax2 = -Infinity; let yMin2 = Infinity; let yMax2 = -Infinity
  let xMin3 = Infinity; let xMax3 = -Infinity; let yMin3 = Infinity; let yMax3 = -Infinity
  const at0 = offset
  const at1 = at0 + stride
  const at2 = at1 + stride
  const at3 = at2 + stride
  for (let i = 0; i < count * 2; i += 2) {
    const z0 = d + Math.sqrt(Math.sqrt(Math.abs(b * x0 - c)))
    const z1 = d + Math.sqrt(Math.sqrt(Math.abs(b * x1 - c)))
    const z2 = d + Math.sqrt(Math.sqrt(Math.abs(b * x2 - c)))
    const z3 = d + Math.sqrt(Math.sqrt(Math.abs(b * x3 - c)))
    const next0 = x0 > 0 ? y0 - z0 + e : x0 === 0 ? y0 + e : y0 + z0 + e
    const next1 = x1 > 0 ? y1 - z1 + e : x1 === 0 ? y1 + e : y1 + z1 + e
    const next2 = x2 > 0 ? y2 - z2 + e : x2 === 0 ? y2 + e : y2 + z2 + e
    const next3 = x3 > 0 ? y3 - z3 + e : x3 === 0 ? y3 + e : y3 + z3 + e
    y0 = a - x0; x0 = next0
    y1 = a - x1; x1 = next1
    y2 = a - x2; x2 = next2
    y3 = a - x3; x3 = next3
    points[at0 + i] = x0; points[at0 + i + 1] = y0
    points[at1 + i] = x1; points[at1 + i + 1] = y1
    points[at2 + i] = x2; points[at2 + i + 1] = y2
    points[at3 + i] = x3; points[at3 + i + 1] = y3
    if (x0 < xMin0) xMin0 = x0
    if (x0 > xMax0) xMax0 = x0
    if (y0 < yMin0) yMin0 = y0
    if (y0 > yMax0) yMax0 = y0
    if (x1 < xMin1) xMin1 = x1
    if (x1 > xMax1) xMax1 = x1
    if (y1 < yMin1) yMin1 = y1
    if (y1 > yMax1) yMax1 = y1
    if (x2 < xMin2) xMin2 = x2
    if (x2 > xMax2) xMax2 = x2
    if (y2 < yMin2) yMin2 = y2
    if (y2 > yMax2) yMax2 = y2
    if (x3 < xMin3) xMin3 = x3
    if (x3 > xMax3) xMax3 = x3
    if (y3 < yMin3) yMin3 = y3
    if (y3 > yMax3) yMax3 = y3
  }
  bounds[first] = { xMin: xMin0, xMax: xMax0, yMin: yMin0, yMax: yMax0 }
  bounds[first + 1] = { xMin: xMin1, xMax: xMax1, yMin: yMin1, yMax: yMax1 }
  bounds[first + 2] = { xMin: xMin2, xMax: xMax2, yMin: yMin2, yMax: yMax2 }
  bounds[first + 3] = { xMin: xMin3, xMax: xMax3, yMin: yMin3, yMax: yMax3 }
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
 * strayed. Its new seed is where a layer that draws the figure stopped, the widest layer first, so it draws the next stretch of that
 * layer's orbit: a seed drawn at random could land on the neighbouring orbit again. Layer 0 always starts on the origin and is left alone,
 * and so is a layer of only a few sprites.
 */
const placeLayers = (params: OrbitParams, layers: number, particlesPerLayer: number): { seeds: [number, number][]; points: Float64Array; bounds: OrbitBounds[] } => {
  const stride = particlesPerLayer * 2
  // Four spare stretches after the layers' own, for the orbits tried from new seeds.
  if (scratch.length < (layers + 4) * stride) scratch = new Float64Array((layers + 4) * stride)
  const points = scratch
  const seeds: [number, number][] = []
  for (let s = 0; s < layers; s++) seeds.push([seedOf(s), seedOf(s)])
  const layerBounds: OrbitBounds[] = []
  let traced = 0
  for (; traced + 4 <= layers; traced += 4) traceFour(params, seeds, traced, particlesPerLayer, points, traced * stride, stride, layerBounds)
  for (; traced < layers; traced++) layerBounds[traced] = traceLayer(params, seeds[traced]![0], seeds[traced]![1], particlesPerLayer, points, traced * stride)
  if (layers < 4 || particlesPerLayer < FIGURE_POINTS) return { seeds, points, bounds: layerBounds }

  const shared = sharedBounds(layerBounds)
  if (!shared) return { seeds, points, bounds: layerBounds }

  const donors: number[] = []
  const strays: number[] = []
  for (let s = layers - 1; s > 0; s--) (agrees(layerBounds[s]!, shared.bounds, shared.slack) ? donors : strays).push(s)
  strays.reverse()

  // A stray layer carries on where a layer that draws the figure left off: the next stretch of the same orbit, so it lands on the figure
  // without guessing. Four are traced at a time (`traceFour`), shared out between the layers still astray, each from another donor.
  const tails = new Map<number, [number, number]>()
  const tailOf = (donor: number): [number, number] => tails.get(donor) ?? [points[(donor + 1) * stride - 2]!, points[(donor + 1) * stride - 1]!]
  const trialSeeds: [number, number][] = []
  const trialLayers = [0, 0, 0, 0]
  const trialDonors = [0, 0, 0, 0]
  const trialBounds: OrbitBounds[] = []
  const spare = layers * stride
  for (let tries = 0; strays.length > 0 && tries < RESEED_TRIES; tries += 4) {
    for (let slot = 0; slot < 4; slot++) {
      const donor = donors[(tries + slot) % donors.length]!
      trialLayers[slot] = strays[slot % strays.length]!
      trialDonors[slot] = donor
      trialSeeds[slot] = tailOf(donor)
      // Two slots on one donor in a round would trace the same stretch twice, which costs nothing and changes nothing.
    }
    traceFour(params, trialSeeds, 0, particlesPerLayer, points, spare, stride, trialBounds)
    for (let slot = 0; slot < 4; slot++) {
      const end = spare + (slot + 1) * stride
      tails.set(trialDonors[slot]!, [points[end - 2]!, points[end - 1]!])
      const layer = trialLayers[slot]!
      const at = strays.indexOf(layer)
      if (at < 0 || !agrees(trialBounds[slot]!, shared.bounds, shared.slack)) continue
      seeds[layer] = trialSeeds[slot]!
      layerBounds[layer] = trialBounds[slot]!
      points.copyWithin(layer * stride, end - stride, end)
      strays.splice(at, 1)
    }
  }
  return { seeds, points, bounds: layerBounds }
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

/**
 * How many cells a side the grid has for a layer of `count` particles. A drawn figure is read coarser the fewer particles trace it, so
 * the gaps between them along a curve don't read as holes. A few sprites are read on the finest grid: each is a shape of its own, and
 * only one that sits on another's image is its partner.
 */
export const fillGrid = (count: number): number =>
  count < FIGURE_POINTS ? FILL_GRID_MAX : Math.max(8, Math.min(FILL_GRID_MAX, 2 * Math.ceil(Math.sqrt(count))))

/** The grid as bits: FILL_GRID_MAX cells a row, 32 to a word, so a row is `ROW_WORDS` words whatever the grid's size. */
const ROW_WORDS = FILL_GRID_MAX / 32
const ROW_SHIFT = Math.log2(FILL_GRID_MAX)
/** One spare row before the first and after the last, so a row's neighbours always exist. */
const drawn = new Uint32Array((FILL_GRID_MAX + 2) * ROW_WORDS)
const across = new Uint32Array((FILL_GRID_MAX + 2) * ROW_WORDS)
const near = new Uint32Array((FILL_GRID_MAX + 2) * ROW_WORDS)
let cells = new Int32Array(0)
let alone = new Int32Array(0)

/** Sets a bit of `near` wherever `drawn` has one in that cell or in one of the eight around it, for the first `rows` rows. */
const spread = (rows: number): void => {
  const words = (rows + 2) * ROW_WORDS
  for (let row = ROW_WORDS; row < words - ROW_WORDS; row += ROW_WORDS) {
    for (let word = 0; word < ROW_WORDS; word++) {
      const here = drawn[row + word]!
      const before = word > 0 ? drawn[row + word - 1]! : 0
      const after = word < ROW_WORDS - 1 ? drawn[row + word + 1]! : 0
      across[row + word] = here | (here << 1) | (before >>> 31) | (here >>> 1) | (after << 31)
    }
  }
  for (let at = ROW_WORDS; at < words - ROW_WORDS; at++) near[at] = across[at - ROW_WORDS]! | across[at]! | across[at + ROW_WORDS]!
}

const boundsOf = (points: Float64Array, count: number, offset: number): OrbitBounds => {
  let xMin = Infinity; let xMax = -Infinity; let yMin = Infinity; let yMax = -Infinity
  for (let i = 0; i < count; i++) {
    const x = points[offset + i * 2]!
    const y = points[offset + i * 2 + 1]!
    if (x < xMin) xMin = x
    if (x > xMax) xMax = x
    if (y < yMin) yMin = y
    if (y > yMax) yMax = y
  }
  return { xMin, xMax, yMin, yMax }
}

/**
 * Draws the half of the figure the attractor leaves out. A balanced Hopalong mirrors across both diagonals, but the rule flips at x = 0,
 * which does not pass through the point the orbit turns around, so one mirror is lost: the figure comes out with a part missing at one
 * end of the mirror it kept (three circles of four, seven of a ring of eight). The lost part is where the half-turn image of the figure
 * around that point falls on empty space.
 *
 * A particle has a partner when the layer has drawn something where its image lands. The ones without are taken in the order the orbit
 * made them and split in two, evenly along that order: one half stays, and each particle of the other half is placed on the image of
 * one that stayed. So the missing part is the exact mirror of what is left of its partner, parts that already have their partner stay
 * exactly as they were, and a figure that is whole is not changed at all. A layer of a few sprites comes out as pairs facing each other
 * across the centre (two hops and their images are four sprites in a square).
 *
 * `points` holds the layer's orbit as x, y pairs from `offset` and is rewritten in place; `bounds` is the box it covers, when known.
 */
export const completeLayer = (points: Float64Array, count: number, centre: [number, number], offset = 0, bounds = boundsOf(points, count, offset)): void => {
  if (count < 2) return
  const centreX = centre[0]
  const centreY = centre[1]
  // A square around the centre that holds the figure and its image, so a cell's image is the cell opposite.
  const reach = Math.max(centreX - bounds.xMin, bounds.xMax - centreX, centreY - bounds.yMin, bounds.yMax - centreY)
  if (!(reach > 0) || !Number.isFinite(reach)) return

  const grid = fillGrid(count)
  const last = grid - 1
  // A hair under a whole grid across, so the farthest particle still lands in the last cell.
  const perUnit = grid / (2 * reach) * (1 - 1e-12)
  const left = centreX - reach
  const bottom = centreY - reach
  if (cells.length < count) {
    cells = new Int32Array(count)
    alone = new Int32Array(count)
  }
  const words = (grid + 2) * ROW_WORDS
  drawn.fill(0, 0, words)
  across.fill(0, 0, words)
  for (let i = 0, at = offset; i < count; i++, at += 2) {
    const column = ((points[at]! - left) * perUnit) | 0
    const row = ((points[at + 1]! - bottom) * perUnit) | 0
    cells[i] = (row << ROW_SHIFT) | column
    drawn[(row + 1) * ROW_WORDS + (column >> 5)]! |= 1 << (column & 31)
  }
  spread(grid)

  // The particles with nothing drawn at their image: in its cell (the cell opposite) or in a cell next to it.
  let aloneCount = 0
  for (let i = 0; i < count; i++) {
    const cell = cells[i]!
    const column = last - (cell & (FILL_GRID_MAX - 1))
    const row = last - (cell >> ROW_SHIFT)
    if ((near[(row + 1) * ROW_WORDS + (column >> 5)]! >>> (column & 31) & 1) === 0) alone[aloneCount++] = i
  }

  // Every other one or so stays, on the golden sequence, which never falls in step with the orbit's own hopping between its parts; the
  // rest go, in order, to the images of the ones that stayed. `stays` and `goes` walk the same list.
  let stays = 0
  let goes = 0
  for (;;) {
    while (stays < aloneCount && Math.imul(stays, GOLDEN_HASH) < 0) stays++
    while (goes < aloneCount && Math.imul(goes, GOLDEN_HASH) >= 0) goes++
    if (stays >= aloneCount || goes >= aloneCount) break
    const from = offset + alone[stays]! * 2
    const to = offset + alone[goes]! * 2
    points[to] = 2 * centreX - points[from]!
    points[to + 1] = 2 * centreY - points[from + 1]!
    stays++
    goes++
  }
}

/**
 * Barry Martin's Hopalong attractor, the orbit layer's original look (the algorithm in Iacopo Sassarini's version, with a fourth-root
 * term): one point hops around the plane and every hop is a particle. Each layer starts from its own slightly random seed, picked so the
 * layers draw the same figure when the setting has one (`placeLayers`), and draws the part of the figure the attractor leaves out
 * (`completeLayer`).
 */
export const hopalongType: OrbitType = {
  key: 'hopalong',
  label: 'Hopalong',
  description: 'Barry Martin’s Hopalong attractor: one point hopping around the plane, leaving arms and petals behind it.',
  knobs: {},
  defaults: { a: orbitConfig.A_DEFAULT, b: orbitConfig.B_DEFAULT, c: orbitConfig.C_DEFAULT, d: orbitConfig.D_DEFAULT, e: orbitConfig.E_DEFAULT },
  generate: (params, layers, particlesPerLayer, write) => {
    const { points, bounds } = placeLayers(params, layers, particlesPerLayer)
    // With no point to turn about there is no image to draw: turning about anything else draws a ghost of the figure.
    const centre = turnCentre(params)
    // The fit to the screen takes the box of everything written plus the origin, where the seeds are. A drawn figure surrounds the
    // origin anyway, but a few sprites sit off to one side of it, so they are written from the point they turn about: their box is then
    // centred on that point, and four sprites in a square fill the screen as a square.
    const shiftX = centre && particlesPerLayer < FIGURE_POINTS ? centre[0] : 0
    const shiftY = centre && particlesPerLayer < FIGURE_POINTS ? centre[1] : 0
    const stride = particlesPerLayer * 2
    for (let s = 0; s < layers; s++) {
      const offset = s * stride
      if (centre) completeLayer(points, particlesPerLayer, centre, offset, bounds[s])
      for (let i = 0, at = offset; i < particlesPerLayer; i++, at += 2) write(s, i, points[at]! - shiftX, points[at + 1]! - shiftY)
    }
  },
}
