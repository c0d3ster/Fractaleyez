import type { OrbitParams, OrbitType } from './orbit-type'

/** The golden ratio. */
export const PHI = (1 + Math.sqrt(5)) / 2

/** 360° / φ², about 137.508°: the turn between seeds that packs a sunflower head with no gaps and no straight rows. */
export const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/** The Fibonacci numbers the Arms knob steps through (1 to 10 on the knob). */
export const FIBONACCI = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89] as const

/** The furthest Angle detunes from the golden angle, in radians (3°). A few hundredths of a degree already bends the arms. */
const MAX_DETUNE = (3 * Math.PI) / 180
/** The most Sharpness scatters a particle, as a share of its distance from the center. */
const MAX_JITTER = 0.12
/** How many quarter turns of the golden spiral the arms wind in from the rim, at the ends of Depth. */
const MIN_QUARTERS = 4
const MAX_QUARTERS = 28

/** A fixed pseudo-random number in [-0.5, 0.5) per particle, so the scatter holds still while the shape morphs every frame. */
const scatter = (layer: number, index: number, salt: number): number => {
  const x = Math.sin(index * 12.9898 + layer * 78.233 + salt * 37.719) * 43758.5453
  return x - Math.floor(x) - 0.5
}

/** An angle wrapped into [-π, π]. */
export const wrapTurn = (angle: number): number => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI))

/** The turn between seeds for a given Angle (`b`): exactly golden at the middle, easing out so small moves near it stay fine. */
export const seedAngle = (b: number): number => {
  const t = (b - 0.5) * 2
  return GOLDEN_ANGLE + Math.sign(t) * t * t * MAX_DETUNE
}

/** How many arms for a given Arms (`a`): a Fibonacci number, 8 at the default. */
export const armCount = (a: number): number => FIBONACCI[Math.min(FIBONACCI.length - 1, Math.max(0, Math.round(a) - 1))]!

/**
 * How much the radius shrinks per seed (as a log) for `arms` arms. Seeds `arms` apart lie on one arm, and this makes that arm a golden
 * spiral at the golden angle: it grows by φ every quarter turn. Angle detunes the turn but keeps this, so the arms curl tighter, straighten
 * into spokes, or curl the other way.
 */
export const seedShrink = (arms: number): number => Math.abs(wrapTurn(arms * GOLDEN_ANGLE)) * (2 * Math.log(PHI)) / (Math.PI * arms)

/** Where particle `index` of a layer sits: which arm, and how far in from the rim along it (0 at the rim, 1 at the deepest point). */
export const armPlace = (index: number, particlesPerLayer: number, arms: number): { arm: number; depth: number } => {
  const perArm = Math.max(1, Math.floor(particlesPerLayer / arms))
  const step = Math.min(perArm - 1, Math.floor(index / arms))
  return { arm: index % arms, depth: perArm > 1 ? step / (perArm - 1) : 0 }
}

type GoldenShape = {
  arms: number
  angle: number
  shrink: number
  /** The log of the rim-to-center ratio the arms span. */
  span: number
  jitter: number
  seeds: number
}

const shapeOf = ({ a, b, c, d, e }: OrbitParams): GoldenShape => {
  const arms = armCount(a)
  return {
    arms,
    angle: seedAngle(b),
    shrink: seedShrink(arms),
    span: (MIN_QUARTERS + d * (MAX_QUARTERS - MIN_QUARTERS)) * Math.log(PHI),
    jitter: ((10 - c) / 10) ** 3 * MAX_JITTER,
    seeds: e,
  }
}

/**
 * dθ / d(ln r) along an arm. A log spiral scaled up by s is the same spiral turned by this × ln s, so turning a copy drawn s times bigger
 * by that much lays it exactly over the others. The visualizer does this per depth copy (`OrbitType.depthTwist`).
 */
export const armPitch = (params: OrbitParams): number => {
  const { arms, angle, shrink } = shapeOf(params)
  return -wrapTurn(arms * angle) / (arms * shrink)
}

/**
 * A Fibonacci dive. Seed n turns n golden angles, like a sunflower's, and shrinks by the same factor every seed, so the head is self-similar
 * like a pinecone or a succulent seen from above: seeds a Fibonacci number apart line up into that many golden-spiral arms, and the particles
 * run along them. A golden spiral scaled up is the same spiral turned, so the visualizer turns each depth copy to match and flying forward
 * winds down one endless spiral.
 */
export const goldenType: OrbitType = {
  key: 'golden',
  label: 'Golden',
  description: 'A Fibonacci dive: seeds turn the golden angle like a sunflower’s, lining up into a Fibonacci number of golden spirals you fly down.',
  knobs: {
    a: { name: 'Arms', description: 'How many spiral arms, always a Fibonacci number: 1, 2, 3, 5, 8, 13, 21, 34, 55 or 89.' },
    b: { name: 'Angle', description: 'The turn between seeds. The middle is the golden angle, where every arm is a golden spiral; either side curls them tighter, straightens them into spokes, or turns them the other way.' },
    c: { name: 'Sharpness', description: 'How exactly the particles follow the arms. Low scatters them into a soft cloud, high draws crisp lines.' },
    d: { name: 'Depth', description: 'How far the arms wind in toward the center before they end. Higher dives deeper.' },
    e: { name: 'Seeds', description: 'At 0 the arms are smooth lines. Higher gathers the particles into the seeds along them, like the dots of a sunflower head.' },
  },
  smooth: true,
  depthTwist: armPitch,
  generate: (params, layers, particlesPerLayer, write) => {
    const { arms, angle, shrink, span, jitter, seeds } = shapeOf(params)
    // One step along an arm is `arms` seeds: this much further round, and this much smaller as a log.
    const stepTurn = wrapTurn(arms * angle)
    const stepShrink = arms * shrink
    const innermost = Math.exp(-span)
    for (let s = 0; s < layers; s++) {
      // Each color layer sits a share of the gap between arms further round, so the layers lie side by side as strands instead of on top
      // of each other (where their colors would add up to white). A layer still lines up with itself at every depth.
      const strand = (s * 2 * Math.PI) / (arms * layers)
      for (let i = 0; i < particlesPerLayer; i++) {
        const { arm, depth } = armPlace(i, particlesPerLayer, arms)
        // Spaced evenly by radius, not by turn: a log spiral's length is proportional to its radius, so this keeps the particles evenly
        // spaced along the arm. Evenly by turn would pile thousands into the tiny inner turns, and the depth copies add them up to white.
        const continuous = -Math.log(1 - depth * (1 - innermost)) / stepShrink
        // Seeds pulls each particle toward the nearest seed on its arm.
        const along = continuous + (Math.round(continuous) - continuous) * seeds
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
