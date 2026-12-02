import { orbitConfig } from '../../config/orbit.config'
import type { OrbitType } from './orbit-type'

/** The golden ratio. */
export const PHI = (1 + Math.sqrt(5)) / 2

/** 360° / φ², about 137.508°: the turn between seeds that packs a sunflower head with no gaps and no straight rows. */
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/** The Fibonacci numbers Arms (Spread) steps through: nine, so the middle of the knob (0.5, Spread's default) is 8. */
export const FIBONACCI = [1, 2, 3, 5, 8, 13, 21, 34, 55] as const

/** How far Drift detunes from the golden angle at its top, in radians (8°): enough to straighten five or more arms into spokes and turn them over. */
const MAX_DETUNE = (8 * Math.PI) / 180
/** The most Sharpness scatters a particle, as a share of its distance from the center. */
const MAX_JITTER = 0.12
/** The opening at the top of Radius, as a share of the outer edge. It grows with the square of Radius, so the default (5) is a narrow tunnel. */
const MAX_OPENING = 0.5
/** The smallest opening (Radius at 1): the arms wind in close enough to the center to read as reaching it. */
const MIN_OPENING = PHI ** -20

/** A fixed pseudo-random number in [-0.5, 0.5) per particle, so the scatter holds still while the shape morphs every frame. */
const scatter = (layer: number, index: number, salt: number): number => {
  const x = Math.sin(index * 12.9898 + layer * 78.233 + salt * 37.719) * 43758.5453
  return x - Math.floor(x) - 0.5
}

/** An angle wrapped into [-π, π]. */
export const wrapTurn = (angle: number): number => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI))

/**
 * The turn between seeds for a given Drift (`e`): exactly golden at 0, easing out so small moves near it stay fine. A negative value turns
 * the other way, which only the beat kick reaches.
 */
export const seedAngle = (e: number): number => GOLDEN_ANGLE + Math.sign(e) * e * e * MAX_DETUNE

/** How many arms for a given Arms (`b`, Spread): a Fibonacci number, from 1 at 0 through 8 at 0.5 to 55 at 1. */
export const armCount = (b: number): number => FIBONACCI[Math.min(FIBONACCI.length - 1, Math.max(0, Math.round(b * (FIBONACCI.length - 1))))]!

/** The Arms value that gives `arms` arms. */
export const armsValue = (arms: (typeof FIBONACCI)[number]): number => FIBONACCI.indexOf(arms) / (FIBONACCI.length - 1)

/** The tunnel opening for a given Radius (`a`), as a share of the outer edge: next to none at 1, about a tenth at 5, half at 10. */
export const openingOf = (a: number): number => Math.max(MIN_OPENING, ((a - 1) / 9) ** 2 * MAX_OPENING)

/**
 * How much the radius shrinks per seed (as a log) for `arms` arms. Seeds `arms` apart lie on one arm, and this makes that arm a golden
 * spiral at the golden angle: it grows by φ every quarter turn. Drift detunes the turn but keeps this, so the arms curl tighter, straighten
 * into spokes, or curl the other way.
 */
export const seedShrink = (arms: number): number => Math.abs(wrapTurn(arms * GOLDEN_ANGLE)) * (2 * Math.log(PHI)) / (Math.PI * arms)

/** How far Seeds (`d`) pulls a particle to its seed: eased out, so 0.5 gathers them most of the way (dots) and 1 stacks them exactly. */
export const seedPull = (d: number): number => 1 - (1 - Math.min(1, Math.max(0, d))) ** 3

/**
 * How many of a layer's particles Golden draws: a whole number on every arm, so the arms stay identical. The particles go round the arms in
 * turn, so the ones left over are the last few, and those are left out (at most one fewer than the arms).
 */
export const goldenDrawn = (particlesPerLayer: number, arms: number): number =>
  particlesPerLayer < arms ? particlesPerLayer : arms * Math.floor(particlesPerLayer / arms)

/**
 * Where particle `index` of a layer sits: which arm, and how far in from the rim along it (0 at the rim, 1 at the opening). Every arm
 * holds the same number; a particle past goldenDrawn is not drawn and only repeats its arm's opening.
 */
export const armPlace = (index: number, particlesPerLayer: number, arms: number): { arm: number; depth: number } => {
  const perArm = Math.max(1, Math.floor(particlesPerLayer / arms))
  const step = Math.min(perArm - 1, Math.floor(index / arms))
  return { arm: index % arms, depth: perArm > 1 ? step / (perArm - 1) : 0 }
}

/**
 * Golden: a tunnel of golden spirals. Seed n turns n golden angles (137.508°), like a sunflower's, and shrinks by the same factor each seed,
 * like a pinecone seen from above, so seeds a Fibonacci number apart line up into that many arms, each a golden spiral at the golden angle.
 * The particles run along the arms from the rim in to the opening, and gather into the seeds as Seeds rises. Each color layer sits a share of
 * the gap between arms further round, so the layers lie side by side as strands.
 */
export const goldenType: OrbitType = {
  key: 'golden',
  label: 'Golden',
  description: 'Golden spirals in a Fibonacci number of arms, their seeds turning the golden angle like a sunflower’s.',
  knobs: {
    a: { name: 'Radius', description: 'The opening in the middle. Higher widens the tunnel, lower runs the spirals into the center.' },
    b: {
      name: 'Arms',
      description: 'How many spiral arms, always a Fibonacci number: 1, 2, 3, 5, 8, 13, 21, 34 or 55.',
      step: 1 / (FIBONACCI.length - 1),
      format: (value) => String(armCount(value)),
    },
    c: { name: 'Sharpness', description: 'How exactly the particles follow the arms. Low scatters them into a soft cloud, high draws crisp lines.' },
    d: { name: 'Seeds', description: 'At 0 the arms are smooth lines. Higher gathers the particles into the seeds along them, like the dots of a sunflower head.' },
    e: { name: 'Drift', description: 'At 0 the seeds turn exactly the golden angle and every arm is a golden spiral. Higher detunes it: the arms curl, straighten into spokes, then turn the other way.' },
  },
  // The same as Hopalong's, so switching types keeps the feel: Radius 5, 8 arms, Sharpness 5.5, Seeds 0.5 (sunflower dots), Drift 0.
  defaults: { a: orbitConfig.A_DEFAULT, b: orbitConfig.B_DEFAULT, c: orbitConfig.C_DEFAULT, d: orbitConfig.D_DEFAULT, e: orbitConfig.E_DEFAULT },
  smooth: true,
  centered: true,
  // The kick moves the detune itself (Drift squared, signed), so its strength reads the same wherever Drift rests.
  kick: (params, amount) => {
    const detune = Math.sign(params.e) * params.e * params.e + amount
    return { ...params, e: Math.sign(detune) * Math.sqrt(Math.abs(detune)) }
  },
  drawn: ({ b }, particlesPerLayer) => goldenDrawn(particlesPerLayer, armCount(b)),
  generate: ({ a, b, c, d, e }, layers, particlesPerLayer, write) => {
    const arms = armCount(b)
    const angle = seedAngle(e)
    const shrink = seedShrink(arms)
    const opening = openingOf(a)
    const jitter = ((10 - c) / 10) ** 3 * MAX_JITTER
    // One step along an arm is `arms` seeds: this much further round, and this much smaller as a log.
    const stepTurn = wrapTurn(arms * angle)
    const stepShrink = arms * shrink
    for (let s = 0; s < layers; s++) {
      // Each color layer sits a share of the gap between arms further round, so the layers lie side by side as strands instead of on top
      // of each other (where their colors would add up to white).
      const strand = (s * 2 * Math.PI) / (arms * layers)
      for (let i = 0; i < particlesPerLayer; i++) {
        const { arm, depth } = armPlace(i, particlesPerLayer, arms)
        // Spaced evenly by radius, not by turn: a log spiral's length is proportional to its radius, so this keeps the particles evenly
        // spaced along the arm instead of piling them into the inner turns.
        const continuous = -Math.log(1 - depth * (1 - opening)) / stepShrink
        // Seeds pulls each particle toward the nearest seed on its arm, eased so the middle already reads as dots, not dashes.
        const along = continuous + (Math.round(continuous) - continuous) * seedPull(d)
        const r = Math.exp(-(arm * shrink + along * stepShrink))
        const theta = strand + arm * angle + along * stepTurn
        const spread = jitter * r
        write(
          s,
          i,
          r * Math.cos(theta) + spread * scatter(s, i, 1),
          r * Math.sin(theta) + spread * scatter(s, i, 2),
        )
      }
    }
  },
}
