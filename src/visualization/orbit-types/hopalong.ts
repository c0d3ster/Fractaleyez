import { orbitConfig } from '../../config/orbit.config'
import type { OrbitParams, OrbitType } from './orbit-type'

/** The box one layer's orbit covers. */
export type OrbitBounds = { xMin: number; xMax: number; yMin: number; yMax: number }

/** How close a layer's box must be to the others', as a share of the larger side, to count as the same shape. */
export const AGREE_SHARE = 0.02

/** How many new seeds a layer that drew a different shape gets before it keeps its first one. */
export const RESEED_TRIES = 8

/** Below this many particles a layer is a handful of sprites, not a drawn figure, and its seeds are left as they fall. */
export const FIGURE_POINTS = 500

/** One hop of the attractor from (x, y); returns the new x and leaves the new y to the caller (`a - x`). */
const hop = ({ b, c, d, e }: OrbitParams, x: number, y: number): number => {
  const z = d + Math.sqrt(Math.sqrt(Math.abs(b * x - c)))
  if (x > 0) return y - z + e
  if (x === 0) return y + e
  return y + z + e
}

/** A layer's seed: layer 0 starts on the origin, each later one a little further out, at random. */
const seedOf = (layer: number): number => layer * 0.005 * (1 - Math.random())

const middle = (values: number[]): number => {
  const sorted = [...values].sort((first, second) => first - second)
  const half = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[half]! : (sorted[half - 1]! + sorted[half]!) / 2
}

/** The box an orbit of `count` hops from (x, y) covers. With `within`, gives up (undefined) on the first point outside it by more than `slack`. */
const boundsFrom = (params: OrbitParams, x: number, y: number, count: number, within?: OrbitBounds, slack = 0): OrbitBounds | undefined => {
  const bounds: OrbitBounds = { xMin: Infinity, xMax: -Infinity, yMin: Infinity, yMax: -Infinity }
  for (let i = 0; i < count; i++) {
    const next = hop(params, x, y)
    y = params.a - x
    x = next
    if (x < bounds.xMin) bounds.xMin = x
    if (x > bounds.xMax) bounds.xMax = x
    if (y < bounds.yMin) bounds.yMin = y
    if (y > bounds.yMax) bounds.yMax = y
    if (within && (x < within.xMin - slack || x > within.xMax + slack || y < within.yMin - slack || y > within.yMax + slack)) return undefined
  }
  return bounds
}

const agrees = (bounds: OrbitBounds, shared: OrbitBounds, slack: number): boolean =>
  Math.abs(bounds.xMin - shared.xMin) <= slack
  && Math.abs(bounds.xMax - shared.xMax) <= slack
  && Math.abs(bounds.yMin - shared.yMin) <= slack
  && Math.abs(bounds.yMax - shared.yMax) <= slack

/**
 * The box most layers share, or undefined when they don't share one. Hopalong's plane is split into separate orbits: with settings that
 * draw clean curves (rings, chains of circles), two seeds a hair apart can land on different ones, so a few layers draw another figure than
 * the rest. When more than half of the layers after the first cover the same box, that box is the picture. A chaotic setting has every
 * layer wander its own way, there is no shared box, and nothing is reseeded.
 */
export const sharedBounds = (layerBounds: readonly OrbitBounds[]): { bounds: OrbitBounds; slack: number } | undefined => {
  const seeded = layerBounds.slice(1)
  if (seeded.length < 3) return undefined
  const bounds: OrbitBounds = {
    xMin: middle(seeded.map((layer) => layer.xMin)),
    xMax: middle(seeded.map((layer) => layer.xMax)),
    yMin: middle(seeded.map((layer) => layer.yMin)),
    yMax: middle(seeded.map((layer) => layer.yMax)),
  }
  const slack = AGREE_SHARE * Math.max(bounds.xMax - bounds.xMin, bounds.yMax - bounds.yMin)
  const agreeing = seeded.filter((layer) => agrees(layer, bounds, slack)).length
  return agreeing * 2 > seeded.length ? { bounds, slack } : undefined
}

/**
 * Every layer's seed. They start as they always did (the same random draws in the same order); then a layer whose orbit covers a different
 * box than most gets new seeds until it draws the shared shape, so every layer forms the same figure and the fit to the screen no longer
 * depends on which layers strayed. Layer 0 always starts on the origin and is left alone, and so is a layer of only a few sprites.
 */
export const layerSeeds = (params: OrbitParams, layers: number, particlesPerLayer: number): [number, number][] => {
  const seeds: [number, number][] = []
  for (let s = 0; s < layers; s++) seeds.push([seedOf(s), seedOf(s)])
  if (layers < 4 || particlesPerLayer < FIGURE_POINTS) return seeds

  const layerBounds = seeds.map(([x, y]) => boundsFrom(params, x, y, particlesPerLayer)!)
  const shared = sharedBounds(layerBounds)
  if (!shared) return seeds

  for (let s = 1; s < layers; s++) {
    if (agrees(layerBounds[s]!, shared.bounds, shared.slack)) continue
    for (let attempt = 0; attempt < RESEED_TRIES; attempt++) {
      const x = seedOf(s)
      const y = seedOf(s)
      const bounds = boundsFrom(params, x, y, particlesPerLayer, shared.bounds, shared.slack)
      if (bounds && agrees(bounds, shared.bounds, shared.slack)) {
        seeds[s] = [x, y]
        break
      }
    }
  }
  return seeds
}

/**
 * Barry Martin's Hopalong attractor, the orbit layer's original look (the algorithm in Iacopo Sassarini's version, with a fourth-root
 * term): one point hops around the plane and every hop is a particle. Each layer starts from its own slightly random seed, picked so the
 * layers draw the same figure when the setting has one (`layerSeeds`).
 */
export const hopalongType: OrbitType = {
  key: 'hopalong',
  label: 'Hopalong',
  description: 'Barry Martin’s Hopalong attractor: one point hopping around the plane, leaving arms and petals behind it.',
  knobs: {},
  defaults: { a: orbitConfig.A_DEFAULT, b: orbitConfig.B_DEFAULT, c: orbitConfig.C_DEFAULT, d: orbitConfig.D_DEFAULT, e: orbitConfig.E_DEFAULT },
  generate: (params, layers, particlesPerLayer, write) => {
    layerSeeds(params, layers, particlesPerLayer).forEach(([seedX, seedY], s) => {
      let x = seedX
      let y = seedY
      for (let i = 0; i < particlesPerLayer; i++) {
        const next = hop(params, x, y)
        y = params.a - x
        x = next
        write(s, i, x, y)
      }
    })
  },
}
