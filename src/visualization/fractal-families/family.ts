import type { Complex } from './complex'
import type { FixedPointResult } from './koenigs'

export type FamousShape = {
  name: string
  re: number
  im: number
  /** The index in the family's tour of the stop at this shape: picking the chip moves the Morph slider there, so it stays on the tour. */
  tourStop: number
}

/** The part of the parameter plane the shape pad shows and accepts. */
export type MapView = { reMin: number; reMax: number; imMin: number; imMax: number }

/** One step of the map in place, on plain numbers (the CPU paths run it thousands of times a frame, so no objects). */
export type StepInPlace = (z: [number, number], cRe: number, cIm: number) => void

/** The GLSL that makes the fractal shader draw this family. Each is the body of a function; see shaders/julia-fragment.glsl.ts. */
export type FamilyGlsl = {
  /** Body of `vec2 familyStep(vec2 z, vec2 c)`: one step of the map. `complexMul` and `complexSquare` are in scope. */
  step: string
  /** Body of `bool familyEscaped(vec2 z)`: true once z has escaped. */
  escaped: string
  /** Body of `float familySmooth(vec2 z, float n)`: the smooth escape count for a z that escaped on step n (0-based). */
  smooth: string
  /**
   * Body of `vec2 familyPerturb(vec2 next, vec2 d)`, for families with `copies`: given a point p on a chain (f(p) = next) and a
   * small offset d, returns f(p + d) - next, computed without losing d to rounding. Lets the shader draw a tiny copy of a zoom
   * point deep inside another point's view at full precision.
   */
  perturb?: string
}

/**
 * What the zoom needs to fly into a copy of one zoom point that sits near another (see zoom-transit.ts). Every point near a
 * repelling fixed point has preimages piling up on it, and the picture around a copy is the picture around the point itself,
 * scaled and turned by the chain's derivative.
 */
export type FamilyCopies = {
  /** The preimage of w (f(z) = w) nearest to `near`. */
  inverseNear: (w: Complex, c: Complex, near: Complex) => Complex
  /** f'(z). */
  derivative: (z: Complex, c: Complex) => Complex
  /** The fixed point Newton's method reaches from `seed`, or null. */
  polish: (c: Complex, seed: Complex) => Complex | null
  /** Everything the zoom needs about a given fixed point (what `fixedPoint` returns when it picks that one). */
  resultAt: (c: Complex, point: Complex) => FixedPointResult
}

/**
 * A family of Julia sets the fractal layer can draw: a map f(z) with one complex parameter c (the "shape"), which the Morph slider and
 * the shape pad move. Everything the endless zoom needs about the family lives here, so the visualizer and the pad stay generic.
 */
export type FractalFamily = {
  /** Stored in presets as the family's index in FRACTAL_FAMILIES; the key is for code and tests. */
  key: string
  /** Name on the Type picker. */
  label: string
  /** Shown in the info strip, in plain words. */
  description: string
  /** 1 for the Types the picker keeps side by side on its top row (z² + c and its powers), 2 for the rest, which fill the other slots. */
  pickerRow: 1 | 2
  /** The family's proper name, shown in the info strip after the friendly label for anyone who knows the math. */
  mathName: string
  /** The map, as text (z² + c), shown with the math name. */
  formula: string
  /** The Morph slider's path through the parameter plane, as [re, im] stops (interpolated with a spline). */
  tour: readonly (readonly [number, number])[]
  famousShapes: readonly FamousShape[]
  mapView: MapView
  /** What the pad's colors mean for this family, added to the pad's hint when it differs from the classic reading (dark is a solid shape). */
  mapHint?: string
  /** Plane radius that fits the whole set at Scale 0.2x. */
  wholeSetRadius: number
  /**
   * How big the parameter plane's features are next to the classic family's (1, a map about 3 units wide). The audio wobble and drift on
   * c, the Switcheroo hops and the manual glide all scale by it, so they move the shape about as much in every family.
   */
  parameterScale: number
  /**
   * Scales this Type's Switcheroo hop, which is still sized by Speed like every Type's (default 1). For a Type whose looks sit only a
   * stop or two apart on its tour, where a full hop would flip to a different look on every beat.
   */
  switcherooHopScale?: number
  /**
   * Adjusts the slow drift and audio offset (already scaled by parameterScale) added to the shape's c, for a family whose look changes
   * abruptly with small moves in some places. Without it the offset is used as is.
   */
  shapeOffset?: (shape: Complex, offset: Complex) => Complex
  /** Where the widest views center, in the plane. */
  wholeSetCenter: Complex
  /**
   * How the zoomed-out views turn this family's Julia sets (radians; the shader's convention, a positive angle turns the picture clockwise),
   * so its black area sits the same way on every load, through the whole tour and whatever the music does.
   */
  northAngle: number
  /**
   * The widest view radius whose loop still wraps without a visible pop (the third-order zoom coordinate's error grows with the cube of
   * the radius); wider views breathe instead of looping. 0.2 was measured for z^2 + c.
   */
  seamSafeRadius: number
  /**
   * When set, the loop runs faster or slower so a zoom by this multiplier per period keeps the classic family's pace: the zoom's speed is
   * ln|lambda| per period, and the families' multipliers range much wider than z^2 + c's. Unset keeps the loop speed as it is.
   */
  referenceMultiplier?: number
  /**
   * Multiplies the loop's speed, for a family whose motion is not a zoom and wants a pace of its own (Nebula's camera circles far
   * slower than a zoom dives). Speed, the music and Wob Wob still scale it. Unset is 1.
   */
  loopPace?: number
  /** Where the zoom dives and how it loops, for parameter c. `previous` is the last frame's fixed point, to stay on the same one. */
  fixedPoint: (c: Complex, previous: Complex | null) => FixedPointResult
  step: StepInPlace
  escaped: (zRe: number, zIm: number) => boolean
  /** True when c is on the "connected, detailed" side of the parameter plane (Switcheroo hops stay on the same side). */
  parameterInSet: (c: Complex) => boolean
  /** The shape pad's picture: a smooth escape count of the critical orbit for parameter c, or -1 when it never escapes. */
  mapIterations: (c: Complex, maxIterations: number) => number
  glsl: FamilyGlsl
  /** Set when the zoom point can jump between far fixed points (Bouquet's Peacock spiral), so the view flies between them. */
  copies?: FamilyCopies
  /**
   * A shape where the picture changes all at once (Bouquet's 1/e, where the black area vanishes and every point escapes). Within about
   * `window` of it the tour slows, by how fast the distance to it shrinks on a log scale, so the change plays out over seconds instead
   * of a flash. With `slider`, the Morph slider is stretched there too: the part within `window` takes `sliderShare` of the slider, all
   * within its first `sliderEnd`; past that the slider runs evenly along the path as everywhere else (see tour-path.ts).
   */
  explosion?: { shape: Complex; window: number; slider?: { sliderEnd: number; sliderShare: number } }
  /** Fades slow-escaping points toward black, so colors grow in as escapes speed up past an explosionShape instead of all at once. */
  slowEscapeFade?: boolean
  /**
   * A whole fragment shader of the family's own, for a Type that is not an escape-time Julia set (Bubbles). It reads the same uniforms
   * as the escape-time shader; `glsl`, `step` and `escaped` are then unused by the drawing.
   */
  fragmentShader?: string
  /**
   * For a Type whose zoom loops at every Scale (Bubbles): the dive still slows to a stop as Scale goes from the seam zone down to the
   * settled zone (0.7x to 0.3x), so the widest views are still pictures like every other Type's.
   */
  diveSettlesWide?: boolean
  /** Lock Layout has nothing to follow on this Type (it lines up the set's black side), so its switch shows grayed out. */
  lockLayoutUnused?: boolean
  /**
   * The Type thumbnail's pixel for such a family, in place of iterating `step`: -1 for black, otherwise a count the thumbnail paints
   * like an escape count. `x`, `y` run over -1 to 1 vertically (y up, wider across), `pixel` is one thumbnail pixel in those units,
   * at the shape `c`.
   */
  thumbnailPixel?: (x: number, y: number, pixel: number, c: Complex) => number
  /**
   * For a family whose own shader needs values measured on the view being drawn: called several times a second with the shape, the
   * loop's progress in periods and the Scale's radius. `exposure` is handed to the shader as `uExposure` (1 without the hook), and
   * `pace` multiplies the loop's speed on top of `loopPace` (so a camera path can travel its shape evenly). Both are eased. Must be
   * cheap: it runs on the main thread. A family with a `camera` is also given where that has got to and where it is being steered.
   */
  frameMeasure?: (c: Complex, phase: number, scaleRadius: number, camera?: readonly number[], steer?: { x: number; y: number }) => { exposure: number; pace: number }
  /**
   * For a family whose shader looks at a 3D shape through a camera (Nebula). The fractal layer keeps the camera (a 3x3 turn matrix,
   * column by column), steps it every frame by how far the loop moved (in periods) and where the Camera Position pad is steering
   * (-1 to 1 each way, y up), and hands it to the shader as `uCamera`. The pad then steers the camera's travel and no longer shifts
   * the picture's center.
   */
  camera?: {
    start: () => readonly number[]
    step: (camera: readonly number[], periods: number, steerX: number, steerY: number) => readonly number[]
  }
}
