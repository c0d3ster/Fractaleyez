import type { OrbitParams, OrbitType } from './orbit-type'

/** 360° / φ², about 137.508°: the turn between seeds that packs a sunflower head with no gaps and no straight rows. */
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/** The furthest Angle detunes from the golden angle, in radians (3°). A few hundredths of a degree already bends the outer spirals. */
const MAX_DETUNE = (3 * Math.PI) / 180
/** The largest Core hole, as a share of the layer's particles added to every seed number. */
const MAX_CORE = 0.08
/** The most Softness scatters a seed, in seed spacings. */
const MAX_JITTER = 1.5

/** The turn between seeds for a given Angle (`b`): exactly golden at the middle, easing out so small moves near it stay fine. */
export const seedAngle = (b: number): number => {
  const t = (b - 0.5) * 2
  return GOLDEN_ANGLE + Math.sign(t) * t * t * MAX_DETUNE
}

/** The radius exponent for a given Pull (`d`): 0.5 at the middle spreads seeds evenly over the disc, more crowds the center. */
export const radiusExponent = (d: number): number => 0.3 + d * 0.4

type GoldenShape = {
  angle: number
  exponent: number
  core: number
  jitter: number
  twist: number
}

const shapeOf = ({ a, b, c, d, e }: OrbitParams, particlesPerLayer: number): GoldenShape => ({
  angle: seedAngle(b),
  exponent: radiusExponent(d),
  core: ((a - 1) / 9) ** 2 * MAX_CORE * particlesPerLayer,
  jitter: ((10 - c) / 10) ** 2 * MAX_JITTER,
  twist: e * 2 * Math.PI,
})

/**
 * Phyllotaxis, how sunflowers, pinecones and daisies place their seeds: seed n turns n golden angles and sits at a radius that grows like
 * √n. The spirals the eye picks out come in consecutive Fibonacci numbers (8, 13, 21, 34…). Each layer starts a golden angle further round,
 * so the layers interleave.
 */
export const goldenType: OrbitType = {
  key: 'golden',
  label: 'Golden',
  description: 'Phyllotaxis, the way a sunflower packs its seeds: each turns the golden angle from the last, and the spirals come in Fibonacci numbers.',
  knobs: {
    a: { name: 'Core', description: 'The empty middle. Low fills the center with seeds, high opens a hole there.' },
    b: { name: 'Angle', description: 'The turn between seeds. The middle is the golden angle, a perfect sunflower; either side bends it into spokes and swirling arms.' },
    c: { name: 'Sharpness', description: 'How exactly each seed sits on its spot. Low scatters them into a soft cloud, high lines them up into crisp spirals.' },
    d: { name: 'Pull', description: 'Where the seeds crowd. The middle spreads them evenly, higher pulls them toward the center, lower pushes them to the rim.' },
    e: { name: 'Twist', description: 'At 0 the spirals run straight out. Higher curls them around the center like the arms of a galaxy.' },
  },
  generate: (params, layers, particlesPerLayer, write) => {
    const { angle, exponent, core, jitter, twist } = shapeOf(params, particlesPerLayer)
    const outer = Math.max(1, (particlesPerLayer + core) ** exponent)
    for (let s = 0; s < layers; s++) {
      const start = s * GOLDEN_ANGLE
      for (let i = 0; i < particlesPerLayer; i++) {
        const n = i + 1 + core
        const r = n ** exponent
        const theta = start + (i + 1) * angle + twist * (r / outer)
        // Seeds sit about r / √n apart, so the scatter scales with the gap around each one.
        const spread = jitter * (r / Math.sqrt(n)) * 1.77
        write(
          s,
          i,
          r * Math.cos(theta) + spread * (Math.random() - 0.5),
          r * Math.sin(theta) + spread * (Math.random() - 0.5),
        )
      }
    }
  },
}
