/**
 * The math behind Tie Dye, on the CPU (the shader in shaders/tie-dye-fragment.glsl.ts runs the same steps per pixel; the Type thumbnail
 * and the tests use this copy).
 *
 * The picture is a dyed, pleated cloth seen in log-polar coordinates: `around` is the angle as a share of a full turn (0 to 1) and
 * `deep` is log r in loop periods (log r / log zoom, less the loop's phase). Everything is built from pieces that repeat exactly once
 * around the circle and once per period (bands with whole numbers of arms and turns, pleats with whole numbers of folds, noise on a
 * lattice that wraps both ways), so the picture joins up around the circle, and zooming in by one period shows the same picture again:
 * the dive loops with no seam at every Scale.
 *
 * A pixel gets two numbers. Its palette position is which dye it took: the band it sits in (a spiral arm, a ring, a blotch), pushed
 * back and forth by the pleats, which is what makes the jagged edges. Its depth is how much dye it took, 0 (a fold the dye barely
 * reached, black) to 1 (a valley where the dye pooled and sat longest, dark and saturated). The black lets the layers behind show
 * through under the `mask` blend.
 *
 * Two things shape a pattern, apart from each other (TieDyeLook): how jagged its pleats are, and how much black it has. Without black
 * the depth stays near the middle, so the cloth is evenly dyed with soft shading and covers everything.
 */
export type TieDyePattern = {
  key: 'bullseye' | 'sunburst' | 'spiral' | 'mandala' | 'crumple'
  /** Palette passes around the circle: 0 for rings, 1 for a spiral whose arms are the palette's colors, 2 for a sunburst's wedges. A whole number. */
  arms: number
  /** Palette passes per loop period going outward. A whole number, so one period later every color is back where it was. */
  turns: number
  /** Folds, coarse and fine. Whole numbers. */
  pleats: readonly [number, number]
  /** Which way the pleats are counted: around the circle (the bands zigzag as they go round), or outward per period (a sunburst's wedges zigzag as they go out). */
  pleatsRun: 'around' | 'outward'
  /** Mirrored wedges around the circle (a mandala's points), 0 for none. The angle is folded back and forth this many times. */
  mirror: number
  /** How far, in palette passes, the bands shift from a mirrored wedge's seam to its middle: what bends rings into petals. Negative pushes the middle outward, so the petals are round with cusps between them. */
  lift: number
  /** The pleats' strength against the spiral's. */
  zigzag: number
}

/** In tour order: each index is a row of the shape pad and a share of the tour. Spiral is in the middle, where the Tour starts. */
export const TIE_DYE_PATTERNS: readonly TieDyePattern[] = [
  { key: 'bullseye', arms: 0, turns: 2, pleats: [30, 62], pleatsRun: 'around', mirror: 0, lift: 0, zigzag: 1 },
  { key: 'sunburst', arms: 2, turns: 0, pleats: [5, 11], pleatsRun: 'outward', mirror: 0, lift: 0, zigzag: 0.6 },
  { key: 'spiral', arms: 1, turns: 1, pleats: [22, 52], pleatsRun: 'around', mirror: 0, lift: 0, zigzag: 1 },
  { key: 'mandala', arms: 0, turns: 2, pleats: [5, 12], pleatsRun: 'around', mirror: 8, lift: -0.45, zigzag: 0.8 },
  // Crumple has no bands or pleats: its dye and creases come from the noise alone.
  { key: 'crumple', arms: 0, turns: 0, pleats: [0, 0], pleatsRun: 'around', mirror: 0, lift: 0, zigzag: 0 },
]
export const CRUMPLE_ROW = TIE_DYE_PATTERNS.length - 1

/** The zoom per loop period. */
export const TIE_DYE_ZOOM = 8
/** The noise lattice's coarsest cells: around the circle and per period. Their ratio (2 pi / log zoom) keeps the cells square on screen. */
export const NOISE_AROUND = 6
export const NOISE_DEEP = 2
export const NOISE_OCTAVES = 3
/** Light streaks per palette pass: the folds the dye barely reached run along the bands. */
export const STREAKS = 6

const fract = (value: number): number => value - Math.floor(value)
const mod = (value: number, by: number): number => value - Math.floor(value / by) * by
const clamp01 = (value: number): number => Math.max(0, Math.min(1, value))
const mix = (a: number, b: number, t: number): number => a + (b - a) * t
const smoothstep = (from: number, to: number, value: number): number => {
  const t = clamp01((value - from) / (to - from))
  return t * t * (3 - 2 * t)
}
/** A triangle wave of period 1: 0 at whole numbers, 1 half way between. */
export const triangle = (value: number): number => Math.abs(2 * (value - Math.floor(value + 0.5)))

// A hash of a lattice point to 0..1 with no sine in it, so the GPU and the CPU agree closely (Dave Hoskins' hash12).
const hash = (x: number, y: number): number => {
  let a = fract(x * 0.1031)
  let b = fract(y * 0.1031)
  const d = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33)
  a += d
  b += d
  return fract((a + b) * a)
}

/** How much of a pattern with this many repeats per pixel survives: all of it below one in six, none of it at one in two. */
const keep = (repeatsPerPixel: number): number => clamp01(1.5 - 3 * repeatsPerPixel)

/**
 * Smooth noise, 0 to 1, that repeats once around the circle and once per period. `scale` multiplies the coarsest lattice, `seed` picks
 * an unrelated field. `perPixel` is how much of the circle one pixel spans: an octave too fine to draw fades to its mean, so the
 * center, where everything gets small, does not shimmer.
 */
export const wrappedNoise = (around: number, deep: number, scale: number, seed: number, perPixel: number): number => {
  let total = 0
  let weight = 0
  let amplitude = 1
  for (let octave = 0; octave < NOISE_OCTAVES; octave++) {
    const cellsAround = NOISE_AROUND * scale * Math.pow(2, octave)
    const cellsDeep = NOISE_DEEP * scale * Math.pow(2, octave)
    const x = around * cellsAround
    const y = deep * cellsDeep
    const column = Math.floor(x)
    const row = Math.floor(y)
    const fx = x - column
    const fy = y - row
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    const offset = 37 * (seed + octave)
    const at = (i: number, j: number): number => hash(mod(column + i, cellsAround) + offset, mod(row + j, cellsDeep) + 2 * offset)
    const value = mix(mix(at(0, 0), at(1, 0), sx), mix(at(0, 1), at(1, 1), sx), sy)
    total += amplitude * (0.5 + (value - 0.5) * keep(perPixel * cellsAround))
    weight += amplitude
    amplitude *= 0.55
  }
  return total / weight
}

export type TieDyeSample = {
  /** Palette position, in palette passes. Bands add whole numbers to it per turn and per period. */
  position: number
  /** How much dye: 0 none (black), 0.5 the plain color, 1 dark and saturated. */
  depth: number
}

// Crumple: blotches of dye, undyed along the creases of the scrunched cloth. `tone` is the fine unevenness every pattern's depth gets.
const crumple = (jagged: number, around: number, deep: number, perPixel: number, blotch: number, tone: number, contrast: number): TieDyeSample => {
  const folds = mix(2, 4, jagged)
  const crease = Math.min(triangle(folds * wrappedNoise(around, deep, 2, 6, perPixel)), triangle(folds * wrappedNoise(around, deep, 2, 7, perPixel) + 0.3))
  const depth = 0.1 + 0.9 * smoothstep(0, 0.75, crease) + tone
  return { position: 2.2 * wrappedNoise(around, deep, 1, 5, perPixel) + 0.5 * blotch, depth: clamp01(0.5 + (depth - 0.5) * contrast) }
}

/** How a pattern is drawn. Each is 0 to 1 and they are independent, so all four corners exist: soft or jagged, with or without black. */
export type TieDyeLook = {
  /** How sharp the pleats are: 0 is wide soft bands with gentle edges, 1 sharp jagged ones. */
  jagged: number
  /** How much black: 0 is evenly dyed with soft shading, 1 has black where the folds kept the dye out and strong light and dark. */
  black: number
}

/** On the black side of the shape pad the black is fully in by this far across, and the pleats only start to sharpen from JAGGED_FROM. */
export const BLACK_FULL = 0.45
export const JAGGED_FROM = 0.5

/**
 * The look at the shape's real part, -1 to 1. 0 is soft with no black. Going left the pleats sharpen and it stays fully dyed. Going
 * right the black comes in first, while the bands are still soft, and then the pleats sharpen: so soft with black sits a little right
 * of the middle and jagged with black at the far right.
 */
export const tieDyeLook = (across: number): TieDyeLook =>
  across <= 0
    ? { jagged: Math.min(1, -across) + 0, black: 0 }
    : { jagged: smoothstep(JAGGED_FROM, 1, across), black: smoothstep(0, BLACK_FULL, across) }

/** One pattern at a point, drawn with a look. */
export const tieDyeSample = (pattern: TieDyePattern, look: TieDyeLook, around: number, deep: number, perPixel: number): TieDyeSample => {
  const jagged = clamp01(look.jagged)
  const black = clamp01(look.black)
  // A mirrored pattern folds the angle back and forth, and reads its noise along the fold, so every wedge is its neighbor's mirror.
  const folded = pattern.mirror > 0 ? triangle(pattern.mirror * around) : around
  const noiseAround = pattern.mirror > 0 ? folded / (2 * pattern.mirror) : around
  const wander = wrappedNoise(noiseAround, deep, 1, 1, perPixel)
  const blotch = wrappedNoise(noiseAround, deep, 2, 2, perPixel)
  const grain = wrappedNoise(noiseAround, deep, 8, 3, perPixel)
  const cloud = wrappedNoise(noiseAround, deep, 4, 4, perPixel)
  const contrast = mix(0.45, 1, black)

  if (pattern.pleats[0] === 0) return crumple(jagged, around, deep, perPixel, blotch, 0.3 * (grain - 0.5) + 0.18 * (cloud - 0.5), contrast)

  // The pleats: two folds, each fading out where it gets too fine to draw. `rate` is how fast their coordinate moves against the angle.
  const outward = (2 * Math.PI) / Math.log(TIE_DYE_ZOOM)
  const foldRate = pattern.mirror > 0 ? 2 * pattern.mirror : 1
  const along = pattern.pleatsRun === 'outward' ? deep : folded
  const rate = pattern.pleatsRun === 'outward' ? outward : foldRate
  const [coarse, fine] = pattern.pleats
  const coarseKeep = keep(perPixel * coarse * rate)
  const fineKeep = keep(perPixel * fine * rate)
  const zig = (0.5 + (triangle(coarse * along + 1.2 * (wander - 0.5)) - 0.5) * coarseKeep + 0.45 * (0.5 + (triangle(fine * along + 2 * (blotch - 0.5)) - 0.5) * fineKeep)) / 1.45
  // The lift follows a quarter sine across a wedge: steep at the seam, flat in the middle, so each wedge is a round petal with a cusp
  // between it and the next, not a straight-sided point.
  const band = pattern.arms * around + pattern.turns * deep + pattern.lift * Math.sin(0.5 * Math.PI * folded)
  const position = band + pattern.zigzag * mix(0.035, 0.15, jagged) * (zig - 0.5) + mix(0.1, 0.05, jagged) * (blotch - 0.5)

  // Streaks along the bands: undyed where a fold kept the dye out, dark where it pooled in a pleat's valley.
  const streakKeep = keep(perPixel * STREAKS * Math.hypot(pattern.arms + (pattern.mirror > 0 ? Math.abs(pattern.lift) * foldRate * 0.5 * Math.PI : 0), pattern.turns * outward))
  const streak = 0.5 + (triangle(STREAKS * position + 0.5 * (cloud - 0.5)) - 0.5) * streakKeep
  const reach = 0.1 + 0.4 * smoothstep(0.35, 0.75, blotch) * (0.35 + 0.65 * zig)
  const soft = 0.25 * (1 - black)
  const light = smoothstep(reach - 0.08 - soft, reach + 0.3 + soft, streak)
  const pool = smoothstep(0.55, 1, streak) * smoothstep(0.3, 0.8, 1 - zig)
  const raw = 0.12 + 0.5 * light + 0.38 * pool + 0.3 * (grain - 0.5) + 0.18 * (cloud - 0.5)
  return { position, depth: clamp01(0.5 + (raw - 0.5) * contrast) }
}

/**
 * One pixel of the picture. `x`, `y` are screen coordinates in view units (the center is 0), `pixel` one pixel's size in the same
 * units, `phase` the loop's progress in periods.
 */
export const tieDyePixel = (pattern: TieDyePattern, look: TieDyeLook, x: number, y: number, pixel: number, phase: number): TieDyeSample => {
  const r = Math.max(Math.hypot(x, y), 1e-6)
  const around = Math.atan2(y, x) / (2 * Math.PI) + 0.5
  const deep = Math.log(r) / Math.log(TIE_DYE_ZOOM) - phase
  return tieDyeSample(pattern, look, around, deep, pixel / (2 * Math.PI * r))
}

/** The pattern drawn at the shape's imaginary part (rounded; the shader blends two patterns between rows). */
export const patternAt = (row: number): TieDyePattern => TIE_DYE_PATTERNS[Math.max(0, Math.min(TIE_DYE_PATTERNS.length - 1, Math.round(row)))]!

/** The depths between which a fold goes from black (the dye never reached it) to its full color. */
export const UNDYED_BELOW = 0.1
export const DYED_FROM = 0.42
/** How much of the dye's color shows at a depth: 0 on the black folds, 1 from DYED_FROM up. */
export const dyeShare = (depth: number): number => smoothstep(UNDYED_BELOW, DYED_FROM, depth)
/** How dark the deepest dye gets, and how much more saturated. */
export const DEEP_SHADE = 0.55
export const DEEP_SATURATION = 1.25
