import * as THREE from 'three'
import { CAMERA_STEER_SCREEN_FRACTION_PER_PAD_UNIT, getParticleCrossfadeDurationMs } from '../config/visualizer.config'
import type { AudioSnapshot } from '../audioanalysis/audio-snapshot'
import type { SliderItem } from '../config/configDefaults'
import type { LayerSections } from '../config/layerSections'
import { buildJuliaFragmentShader, juliaVertexShader } from './shaders/julia-fragment.glsl'
import { getFractalFamily, FRACTAL_FAMILIES, koenigsPoint, quadraticFamily, type Complex, type FamilyCopies, type FixedPointResult, type FractalFamily } from './fractal-families'
import { userConfig } from '../config/user.config'
import { userHeading } from '../config/heading'
import { HeadingFollower } from '../config/headingFollower'
import { FRACTAL_MAX_ITERATIONS, QUALITY_PROFILES } from '../config/quality.config'
import { getDisplayedColor } from '../config/displayedColor'
import { LUT_SIZE } from '../config/paletteLut'
import { JULIA_SCALE, SCALE_UNITS_PER_SLIDER_STEP } from '../config/juliaScale.config'
import { currentKey, ghostKey, ghostStore } from '../utils/ghostStore'
import { stepToward } from './step-toward'
import { frameAxis } from './frame-axis'
import { pathToSlider, sliderToPath, tourPoint } from './tour-path'
import { DiveTransit, TRANSIT_RELEASE_RADIUS } from './dive-transit'
import { CHAIN_ON_SCREEN, findChain, ZoomTransit, type View, type ViewMotion } from './zoom-transit'
import { CHAIN_MAX } from './shaders/julia-fragment.glsl'
import { startupTimeline } from './perf/startup'
import { SHAPE_EASE_SECONDS, SHAPE_MAX_TRANSITION_SECONDS, SHAPE_VELOCITY_HALF_LIFE_SECONDS, ShapeGlider } from './shape-glider'

const TOUR_GHOST = ghostKey('fractal', 'tour')
const TOUR_CURRENT = currentKey(TOUR_GHOST)

// A tier change moves the iteration cap this fast (Quality to Balanced, 128 to 96, takes about half a second).
const ITERATION_STEP_PER_SECOND = 64

// Switcheroo hops to a neighboring look on each beat, never straying more than MAX_HOPS hops from the
// slider's home position. The hop size grows with Speed but slower than linearly (the glide rate already
// scales with Speed): 2 tour points at the default Speed of 2, about 10 at Speed 20, never under 1.
const SWITCHEROO_HOP_POINTS_AT_DEFAULT_SPEED = 2
const SWITCHEROO_HOP_SPEED_EXPONENT = 0.7
const SWITCHEROO_MIN_HOP_POINTS = 1
const SWITCHEROO_MAX_HOPS = 2

// The shape glides to a new tour position at a steady rate in tour points per second, proportional to
// the Speed slider, so a long jump visibly sweeps through the shapes in between. Speed is floored so
// the glide still moves at Speed 0. The cap on how long a transition may take, and the easing, live in
// ShapeGlider.
const SHAPE_POINTS_PER_SEC_PER_SPEED = 0.3
const SHAPE_MIN_SPEED = 0.5

// Manual shape (the shape pad). The glide rate is in c units per second per unit of Speed: about the
// distance between neighboring tour points (0.12) times SHAPE_POINTS_PER_SEC_PER_SPEED. While the
// pointer is dragging, the shape follows it closely instead of gliding.
const MANUAL_C_UNITS_PER_SEC_PER_SPEED = 0.035
// Manual hops use the same Speed scaling as the tour: this distance (in c units) is for 2 tour points'
// worth of hop, and the radius around the chosen point is MAX_HOPS hops.
const MANUAL_HOP_DISTANCE_PER_TOUR_POINT = 0.06
// Cyclone eases in and out instead of snapping: the warp amount closes half the gap to its target this often.
const CYCLONE_HALF_LIFE_SECONDS = 0.4

const ZOOM_PULL_HALF_LIFE_SECONDS = 15
const ORIENT_HALF_LIFE_SECONDS = 0.6
// Lock Layout: how quickly a dive left off from its usual turn (after a shape change) is drawn back, how quickly the zoomed-out
// views take the turn away, and how quickly switching the setting takes effect.
const SPIN_PULL_HALF_LIFE_SECONDS = 10
const WIDE_SPIN_PULL_HALF_LIFE_SECONDS = 0.15
// Fully zoomed out from here on: the turn is set exactly, not eased.
const WIDE_EXACT_BLEND = 0.999

// The signed angle from one direction to another, the short way round: in (-pi, pi].
const angleBetween = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from))
const LOCK_HALF_LIFE_SECONDS = 0.3

const C_DRIFT_RADIUS = 0.015
const C_DRIFT_SPEED = 0.04
const BASS_C_INFLUENCE = 0.04
const TREBLE_C_INFLUENCE = 0.04

// c only moves this fraction of the way toward its (audio + drift) target at each wrap --
// a full snap-to-target broke self-similarity outright (confirmed: freezing c entirely made
// the wrap seamless, so consecutive loops must stay close to each other, not jump to wherever
// the target happens to be). This spreads any given amount of evolution across many loops.
const WRAP_C_LERP_FACTOR = 0.08

// Hard cap on how far c may move at one wrap. Measured offline (at a 0.012 start radius): steps of
// 0.0001 or less keep the wrap within ~1% of the zero-step mismatch, while 0.001+ more than doubles it.
const MAX_C_STEP_PER_WRAP = 0.0001

const EMA_HALF_LIFE_SECONDS = 0.12

// Loop progress (t) per second at rest, scaled by the music speed multiplier below.
const BASE_LOOP_SPEED = 0.04

// Each loop spans this many self-similarity periods (zoom by |lambda|^N, rotate by N*arg(lambda)).
// Any whole number of periods is still an exact match at the wrap, and it makes each loop dive deeper.
const LOOP_PERIODS = 2
// Where two periods dive past what 32-bit floats can resolve around the zoom point (Bouquet's and Ribbon's steepest stops,
// where the GPU's exp and sin add their own error), the loop spans one period and runs twice as often, so the zoom speed is
// the same and the deepest view stays sharp. The wrap is seamless either way. The limit is float spacing at the zoom point
// over the size of a pixel at the deepest point, for a 1080-pixel-tall view.
const MAX_FLOAT_SPACING_PER_PIXEL = 0.25
const REFERENCE_HALF_HEIGHT_PX = 540
const FLOAT32_EPSILON = Math.pow(2, -23)

// Radius of the view at t=0 at the default Scale (1.5x). This has to be small enough that the whole frame
// already sits deep in the region where Koenigs linearization holds well --
// 1.4 (comparable to the whole Julia set's extent) made the wrap an obvious pop.
const W_START = 0.006

// The Scale slider sets that starting radius, log-spaced: 1.5x is W_START and 0.2x is the whole Julia set.
// Below 0.2x the set keeps shrinking in the frame (the "eyeball" zone) down to half its whole-set size at
// the slider's 0.1x minimum. Above 1.5x it dives up to 3x deeper by 2.0x.
const SCALE_DEFAULT = JULIA_SCALE.default
const SCALE_WHOLE_SET = JULIA_SCALE.wholeSet
const SCALE_MIN = JULIA_SCALE.min
// The eyeball zone's smallest picture, as a multiple of the family's whole-set radius.
const EYEBALL_RADIUS_FACTOR = 2
// Motion (dive, spin, orient turn) finishes settling at this Scale, so 0.3x down is a still picture.
const SCALE_SETTLED = JULIA_SCALE.settled
// Where the dive is fully under way again for a Type whose dive settles wide (FractalFamily.diveSettlesWide).
const SCALE_SEAM = JULIA_SCALE.seam
const DEEP_SCALE_SPAN = 0.5
const DEEP_SCALE_FACTOR = 3
// Measured wrap mismatch of the 3rd-order Koenigs loop grows with the cube of the starting radius: for z^2 + c it is
// sub-pixel up to about 0.2 (roughly Scale 0.7x) and pops beyond that (each family's seamSafeRadius). Wider views
// swap the sawtooth zoom for a breathing one (zoom in and back out, seamless by construction), and never dive past
// the radius where the shader's series blend begins (WIDE_DIVE_FLOOR_FACTOR times the seam-safe radius).
const WIDE_DIVE_FLOOR_FACTOR = 1.25
// Where the shader's series blend begins (WIDE_START in julia-fragment.glsl.ts): the breathing dive never goes below it either.
const SERIES_BLEND_START_RADIUS = 0.25
// The most a family's referenceMultiplier may speed the loop up or slow it down.
const ZOOM_RATE_MIN_FACTOR = 0.4
const ZOOM_RATE_MAX_FACTOR = 2.5
// The longest step a Type crossfade takes in one frame (see stepFamilyFade).
const FAMILY_FADE_MAX_STEP_SECONDS = 0.05
// What the picture fading out after a Type change takes from the new one each frame: everything but its own shape.
const SHARED_UNIFORMS = [
  'uSpin', 'uLogZoom', 'uWStart', 'uAspect', 'uHuePhase', 'uPaletteCycles', 'uPalettePhase', 'uCenterOffset', 'uIterOffset',
  'uRotation', 'uLean', 'uCyclone', 'uSaturation', 'uGlow', 'uShockRadius', 'uShockStrength', 'uMaxIter', 'uCamera',
] as const
const WIDE_BLEND_HALF_LIFE_SECONDS = 0.4
// A family's measured exposure (FractalFamily.frameMeasure) reaches the shader this fast, so a sudden change in what the frame
// gathers (the camera passing close to the shape) is a quick fade, not a flicker.
const EXPOSURE_HALF_LIFE_SECONDS = 0.25
// It is measured this often, not every frame: the measure runs on the main thread, and the shader's value eases anyway.
const EXPOSURE_MEASURE_SECONDS = 0.1
// The measured pace follows more slowly than the exposure: it is a noisier measure, and a pace that twitches is worse than one that lags.
const PACE_HALF_LIFE_SECONDS = 0.5
const RADIUS_HALF_LIFE_SECONDS = 0.15
// A view radius this close to its target (in log space) counts as there (see settle).
const SETTLED_LOG_RADIUS = 1e-3
// A zoom point that moves farther than this many view radii (and at least DIVE_JUMP_MIN_DISTANCE) in one frame jumped to
// another point, which gets a pull-out and dive (DiveTransit) instead of a cut. Shape changes move it far less per frame.
const DIVE_JUMP_RADII = 20
const DIVE_JUMP_MIN_DISTANCE = 0.1
// A point followed across a frame's shape change, in POLISH_STEPS steps, must land this close each step, or it is another point.
const POLISH_REACH = 0.05
const POLISH_STEPS = 16
// The most a view changes in one frame of ordinary motion; more is a wrap or a jump (see trackViewMotion).
const MAX_VIEW_LOG_STEP = 0.05
const MAX_VIEW_ANGLE_STEP = 0.1
const MAX_VIEW_ITER_STEP = 0.3


const scaleToRadius = (scale: number, wholeSetRadius: number): number => {
  if (scale >= SCALE_DEFAULT) return W_START * Math.pow(DEEP_SCALE_FACTOR, -(scale - SCALE_DEFAULT) / DEEP_SCALE_SPAN)
  if (scale >= SCALE_WHOLE_SET) {
    const wideness = (SCALE_DEFAULT - scale) / (SCALE_DEFAULT - SCALE_WHOLE_SET)
    return W_START * Math.pow(wholeSetRadius / W_START, wideness)
  }
  const eyeball = (SCALE_WHOLE_SET - Math.max(SCALE_MIN, scale)) / (SCALE_WHOLE_SET - SCALE_MIN)
  return wholeSetRadius * Math.pow(EYEBALL_RADIUS_FACTOR, eyeball)
}

// Zoom speed = base * (1 + smoothed energy * gain + beat envelope * boost), capped.
// Energy is the mean deviation from 128 on a 0-128 scale, so typical music sits around 5-30.
const ENERGY_EMA_HALF_LIFE_SECONDS = 0.3
const ENERGY_SPEED_GAIN = 0.2
const PEAK_SPEED_BOOST = 1.5
const MAX_SPEED_MULTIPLIER = 8

// The shared user sliders map onto the Julia view. The default speed (2) keeps the base pace;
// rotation spins the whole view about the fixed point, which keeps the loop seamless.
const SPEED_DEFAULT = 2

// Switcheroo hop size in tour points for the current Speed, times the Type's own scale (FractalFamily.switcherooHopScale).
export const switcherooHopPoints = (speed: number, scale = 1): number => scale * Math.max(
  SWITCHEROO_MIN_HOP_POINTS,
  SWITCHEROO_HOP_POINTS_AT_DEFAULT_SPEED * Math.pow(Math.max(SHAPE_MIN_SPEED, speed) / SPEED_DEFAULT, SWITCHEROO_HOP_SPEED_EXPONENT),
)

// The pad position (in its own units) that steers a family's camera all the way (FractalFamily.camera): the Sway slider's default reach.
const CAMERA_STEER_FULL_PAD = 200
// Steering reads the same shared camera position the Camera Position pad writes (and Hopalong's
// camera reads), in pad units clamped to +/- user.sway (0-500); the shift per pad unit is shared
// with the Hopalong shockwave so both waves start from the same spot.
const STEER_EMA_HALF_LIFE_SECONDS = 0.7

// Effect tuning. Each mirrors a Hopalong effect behind the same checkbox.
const WOBWOB_RECOIL = 2
// Ring speed is the post-processing shockwave's formula (see PostEffects.render): the Speed slider over 15 plus a beat term,
// with a small base added so the ring keeps pace with it.
const SHOCKWAVE_BASE_SPEED = 0.15
const SHOCKWAVE_BEAT_SPEED_GAIN = 1.25
const SHOCKWAVE_MAX_RADIUS = 3
const GLOW_ENERGY_REFERENCE = 30

const HUE_DRIFT_PER_SEC = 0.015
// Near a family's explosion the tour slows to PACE_LOG_RATE of log-distance per tour point, never below PACE_MIN, so the distance to it
// shrinks or grows by a steady factor per second instead of flashing past; the slowing fades out past the family's window. At Speed 2
// Bouquet's crossing of 1/e takes about 7 s instead of 1.7, with the colors growing in over about 2.
const PACE_LOG_RATE = 3
const PACE_MIN = 0.002
const PACE_PROBE = 1e-4
const HUE_PEAK_JUMP = 0.12


// Lock Layout keeps the black area at the bottom of what is on screen, measured by frameAxis (frame-axis.ts).
// How one-sided the black area must be before the view follows it, ramping to full following over the next
// FRAME_STRENGTH_RAMP. Below that (no black, black everywhere, or black on opposite sides) the view holds still.
// The most escape-time steps a frame measurement runs (the shader's cap goes higher at the top tiers).
const FRAME_MAX_ITER = 160
const FRAME_MIN_STRENGTH = 0.002
const FRAME_STRENGTH_RAMP = 0.004
const LOCK_ORIENT_HALF_LIFE_SECONDS = 0.35
const FRAME_MEASURE_INTERVAL_SECONDS = 0.1
const LOCKED_SHOWN_HALF_LIFE_SECONDS = 0.12
const LOCK_IDLE_HALF_LIFE_SECONDS = 2
const LOCK_MASS_HALF_LIFE_SECONDS = 0.5
// Lock Layout fades out below LOCK_FULL_LAMBDA and is off at LOCK_MIN_LAMBDA: the zoom per self-similarity period. Every other tour stop is above 1.45.
const LOCK_MIN_LAMBDA = 1.15
const LOCK_FULL_LAMBDA = 1.4

// Direction (in the complex plane, radians) from the zoom point toward where the filled region is, found by
// sampling the escape-time on rings around the zoom point at the loop's starting radius and averaging the
// directions of the points that stay bounded (points that escape late count for a bit less). Used to turn each
// shape so that region faces down. Returns null when nothing stands out (a symmetric or empty view).
const ORIENT_DIRECTIONS = 48
const ORIENT_RING_RADII = [0.5, 1, 1.5, 2]
const ORIENT_MAX_ITER = 100
const orbit: [number, number] = [0, 0]
const massDirection = (family: FractalFamily, c: Complex, fixed: FixedPointResult): number | null => {
  let sumX = 0
  let sumY = 0
  let total = 0
  for (let i = 0; i < ORIENT_DIRECTIONS; i++) {
    const angle = (i / ORIENT_DIRECTIONS) * Math.PI * 2
    const cosA = Math.cos(angle)
    const sinA = Math.sin(angle)
    for (const ring of ORIENT_RING_RADII) {
      const start = koenigsPoint(fixed, { re: W_START * ring * cosA, im: W_START * ring * sinA })
      orbit[0] = start.re
      orbit[1] = start.im
      let weight = 1
      for (let n = 0; n < ORIENT_MAX_ITER; n++) {
        family.step(orbit, c.re, c.im)
        if (family.escaped(orbit[0], orbit[1])) {
          // Late escapers are near the set and count for more; early escapers are far away and barely count.
          weight = 0.6 * Math.pow(n / ORIENT_MAX_ITER, 2)
          break
        }
      }
      sumX += weight * cosA
      sumY += weight * sinA
      total += weight
    }
  }
  return total > 0 && Math.hypot(sumX, sumY) > 0.05 * total ? Math.atan2(sumY, sumX) : null
}

// The one place the shape position is read: the Fractal config's Morph slider, as 0 to 1 along the tour.
const getShapePosition = ({ value, min, max }: SliderItem): number => {
  return Math.max(0, Math.min(1, (value - min) / (max - min)))
}

// A Type's mesh, with the material type three's untyped Mesh loses.
type FamilyMesh = THREE.Mesh & { material: THREE.ShaderMaterial }

/** How many self-similarity periods the next loop spans: two, or one where two would dive past float precision. */
export const loopPeriodsFor = (fixedX: number, fixedY: number, lambdaMag: number, startRadius: number): number => {
  const largest = Math.max(Math.abs(fixedX), Math.abs(fixedY), Number.MIN_VALUE)
  const spacing = Math.pow(2, Math.floor(Math.log2(largest))) * FLOAT32_EPSILON
  const deepestPixel = startRadius * Math.pow(lambdaMag, -LOOP_PERIODS) / REFERENCE_HALF_HEIGHT_PX
  return spacing / deepestPixel > MAX_FLOAT_SPACING_PER_PIXEL ? 1 : LOOP_PERIODS
}

/** What the config UI's shape pad draws (window.getJuliaShape). */
export type JuliaShape = {
  re: number
  im: number
  manual: boolean
  hue: number
  saturation: number
  targetRe: number
  targetIm: number
  homeRe: number
  homeIm: number
}

export class JuliaVisualizer {
  private scene: THREE.Scene | null = null
  private camera: THREE.OrthographicCamera | null = null
  private material: THREE.ShaderMaterial | null = null

  private smoothBass = 0
  private smoothTreble = 0
  private smoothEnergy = 0
  // Starts where the dial points, so a fractal layer created after a preset set the bearing starts on it.
  private rotation = userHeading.angle
  // How far the view tilts on top of `rotation` (the People tab's Lean), in radians clockwise. Never added into `rotation`, so the dial does not see it.
  private lean = 0
  // Where the center goes on top of the steering (the People tab's Tunnel), as shares of the screen, y up. Never added into the steering.
  private readonly tunnel = { x: 0, y: 0 }
  private readonly headingFollower = new HeadingFollower(userHeading)
  private steerX = 0
  private steerY = 0
  private driftPhase = 0
  private loopProgress = 0
  private lastWrapIndex = 0
  private loopT = 0
  // The family whose measured exposure the shader has (see EXPOSURE_HALF_LIFE_SECONDS).
  private exposureFamily: FractalFamily | null = null
  // The camera of a family that has one (FractalFamily.camera), where it has got to, and the family it belongs to.
  private orbitCamera: readonly number[] | null = null
  private orbitCameraFamily: FractalFamily | null = null
  // How far the loop moved this frame, in periods, and where the pad is steering (-1 to 1 each way, y up): what the camera steps by.
  private periodsThisFrame = 0
  private cameraSteer = { x: 0, y: 0 }
  private exposureTarget = 1
  private exposureAge = 0
  // The loop pace the family measured (FractalFamily.frameMeasure), eased; it scales next frame's loop progress.
  private paceTarget = 1
  private measuredPace = 1
  private loopPeriods = LOOP_PERIODS
  private readonly diveTransit = new DiveTransit()
  // The drift and audio offset added to the tour's shape last frame; tour pacing measures the shape actually drawn.
  private shapeOffset: Complex = { re: 0, im: 0 }
  // Flying between two far zoom points through a copy of the weaker one (families with copies; see zoom-transit.ts).
  private zoomTransit: ZoomTransit | null = null
  private zoomTransitC: Complex | null = null
  private zoomTransitFixed: FixedPointResult | null = null
  private zoomTransitKoenigs: { k2: Complex; k3: Complex } | null = null
  // The view drawn last frame and how fast it was changing, where a fly starts from.
  private lastView: View | null = null
  private viewMotion: ViewMotion | null = null
  // The zoom point and c used last frame, held by a transit, and the radius the shader drew (to tell when the view is wide).
  private lastFixed: FixedPointResult | null = null
  private lastEffectiveC: Complex | null = null
  private shownRadius = W_START
  // The dive's own turn (see the zoom step in update). 1 while Lock Layout is on, 0 off, easing between.
  private spinAngle = 0
  private lockAmount = 1
  // The fixed point of the shape without the drift and audio offset, which the black-faces-down turn is measured from.
  private previousShapeFixedPoint: Complex | null = null
  private logZoom = 0
  private orientAngle = 0
  // Which way the dive's black area faces (the turn that puts it at the bottom); null until measured.
  private massOrient: number | null = null
  // Lock Layout's turn, kept so the visible frame's black area sits at the bottom (see frameAxis).
  private lockOrient: number | null = null
  private frameMeasureWait = 0
  // The frame's black area, averaged over the last half second or so, in the lock's own frame (see the Lock Layout step in update).
  private lockMassX = 0
  private lastMeasured: { cx: number; cy: number; radius: number; iterations: number | null; planeAngle: number; strength: number } | null = null
  private lockMassY = 0
  private hasOrient = false
  private huePhase = 0
  // The chosen Color palette, as a one-row texture the shader reads; paletteKey is the palette it was last filled for.
  private readonly paletteTexture = new THREE.DataTexture(new Uint8Array(LUT_SIZE * 4), LUT_SIZE, 1, THREE.RGBAFormat)
  private paletteKey = ''
  private cycloneAmount = 0
  private hasStartedLoop = false
  // The iteration cap the tier asks for, and the one the shader runs now (null until the first tier is applied).
  private iterationTarget = QUALITY_PROFILES.quality.fractalIterations
  private iterationCurrent: number | null = null

  // The small drift/audio offset on top of the tour's c for the CURRENT loop. It only steps toward its
  // (drift + audio) target at the wrap instant -- self-similarity wants c steady across a wrap, otherwise
  // the two ends of the zoom are different Julia sets and the wrap pops. Intentional shape changes
  // (the Shape slider, Switcheroo hops) are different: they morph continuously in time, so no seam.
  private loopOffsetX = 0
  private loopOffsetY = 0

  // Shape source: by default the Morph slider walks the tour; dragging the shape pad (or choosing a
  // famous shape) switches to a manual point in the c plane until the Morph slider moves again.
  private tourGlider = new ShapeGlider()
  // Whether this Type has drawn a shape yet. The first one is placed at once; later ones are glided to.
  private isShapePlaced = false
  private switcherooHop = 0
  private lastTourValue: number | null = null
  private viewRadius = W_START
  private hasViewRadius = false
  private wideBlend = 0
  private manual = false
  private manualRe = 0
  private manualIm = 0
  private manualHomeRe = 0
  private manualHomeIm = 0
  private manualHopRe = 0
  private manualHopIm = 0
  private manualVelocityRe = 0
  private manualVelocityIm = 0
  private shapeRe = 0
  private shapeIm = 0
  private hasShape = false
  private shockAge = -1
  // The fractal family drawn (the Fractal config's Type) and the fixed point the zoom sat on last frame, so it stays on the same one.
  private family: FractalFamily = quadraticFamily
  private previousFixedPoint: Complex | null = null
  // One mesh per Type, made once and kept (hidden while not drawn), so its shader compiles only once: three.js frees a program as soon as no
  // material uses it, so making a material per switch compiled the shader again on every Type change, a freeze of a few hundred ms.
  private readonly familyMeshes = new Map<FractalFamily, FamilyMesh>()
  private mesh: FamilyMesh | null = null
  // Types whose shader has compiled (drawn at least once).
  private readonly warmedFamilies = new Set<FractalFamily>()
  // The type being faded out after a Type change, drawn under the new one until the fade ends; 0 to 1 through the fade.
  private outgoing: FamilyMesh | null = null
  private familyFade = 1
  private readonly geometry = new THREE.PlaneGeometry(2, 2)
  private lastLambdaMag = 0
  private shockRadius = 0

  /** `sections` are the Fractal layer's own (layerSections), read live. */
  constructor(private readonly sections: LayerSections<'fractal'>) {}

  // Draws into a render target with the layer compositor's shared renderer through renderTo().
  init(): void {
    this.family = getFractalFamily(this.sections.fractal.family.value)
    this.scene = new THREE.Scene()
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    this.paletteTexture.wrapS = THREE.RepeatWrapping
    this.paletteTexture.magFilter = THREE.LinearFilter
    this.paletteTexture.minFilter = THREE.LinearFilter

    FRACTAL_FAMILIES.forEach((family) => {
      const mesh = new THREE.Mesh(this.geometry, this.createMaterial(family)) as FamilyMesh
      mesh.visible = family === this.family
      this.familyMeshes.set(family, mesh)
      this.scene?.add(mesh)
    })
    this.mesh = this.familyMeshes.get(this.family) ?? null
    this.material = this.mesh?.material ?? null

    window.addEventListener('resize', this.onResize)
  }

  private createMaterial(family: FractalFamily): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      vertexShader: juliaVertexShader,
      fragmentShader: buildJuliaFragmentShader(family),
      uniforms: {
        uC: { value: new THREE.Vector2() },
        uFixedPoint: { value: new THREE.Vector2() },
        uOrient: { value: 0 },
        uSpin: { value: 0 },
        uLogZoom: { value: 0 },
        uWStart: { value: W_START },
        uAspect: { value: window.innerWidth / window.innerHeight },
        uHuePhase: { value: 0 },
        uPaletteCycles: { value: 1 },
        uPalettePhase: { value: 0 },
        uPalette: { value: this.paletteTexture },
        uCenterOffset: { value: new THREE.Vector2() },
        uIterOffset: { value: 0 },
        uRotation: { value: 0 },
        uLean: { value: 0 },
        uKoenigs2: { value: new THREE.Vector2() },
        uKoenigs3: { value: new THREE.Vector2() },
        uCyclone: { value: 0 },
        uSaturation: { value: 1 },
        uGlow: { value: 0 },
        uShockRadius: { value: 0 },
        uShockStrength: { value: 0 },
        uMaxIter: { value: this.iterationCurrent ?? QUALITY_PROFILES.quality.fractalIterations },
        uOpacity: { value: 1 },
        uExposure: { value: 1 },
        uCamera: { value: new THREE.Matrix3() },
        uChainLen: { value: 0 },
        uChainPoints: { value: Array.from({ length: CHAIN_MAX + 1 }, () => new THREE.Vector2()) },
        uChainOffset: { value: new THREE.Vector2() },
        uSeriesWeight: { value: 1 },
      },
    })
  }

  private onResize = (): void => {
    this.familyMeshes.forEach(({ material }) => {
      material.uniforms.uAspect!.value = window.innerWidth / window.innerHeight
    })
  }

  /**
   * Compiles the shown Type's shader without holding up a frame (its long loop takes a while to compile); the layer joins once it is done.
   * The other Types compile later, one at a time, through compileNextFamily.
   */
  compile(renderer: THREE.WebGLRenderer): Promise<void> {
    return this.compileFamily(renderer, this.family)
  }

  /**
   * Compiles one Type the viewer has not seen yet, off the main thread like compile, whether or not the picker is released, since a
   * preset can use any. Resolves false once every Type is ready. A Type picked before its turn compiles when it first draws, as before.
   */
  async compileNextFamily(renderer: THREE.WebGLRenderer): Promise<boolean> {
    const next = FRACTAL_FAMILIES.find((family) => !this.warmedFamilies.has(family))
    if (!next) return false
    await this.compileFamily(renderer, next)
    return FRACTAL_FAMILIES.some((family) => !this.warmedFamilies.has(family))
  }

  // Compiles one Type alone: the others are hidden while three walks the scene, which it does before compileAsync returns.
  private async compileFamily(renderer: THREE.WebGLRenderer, family: FractalFamily): Promise<void> {
    const { scene, camera } = this
    const mesh = this.familyMeshes.get(family)
    if (!scene || !camera || !mesh) return
    const shown = new Map([...this.familyMeshes.values()].map((other) => [other, other.visible]))
    shown.forEach((_visible, other) => {
      other.visible = other === mesh
    })
    // The span is what the main thread pays to start the compile; the compile itself runs in the browser's own threads.
    const compiling = startupTimeline.span(`fractal-type:${family.key}`, () => renderer.compileAsync(mesh, camera, scene))
    shown.forEach((visible, other) => {
      other.visible = visible
    })
    await compiling
    this.warmedFamilies.add(family)
  }

  /**
   * How many escape-time iterations each pixel runs at most; the quality tier sets it. The cap is the thickness of the black inside the
   * set and of the detail at its edge, so a tier change moves it at `ITERATION_STEP_PER_SECOND` instead of snapping, which would redraw
   * the whole picture in one frame. The first value applies at once.
   */
  setMaxIterations(iterations: number): void {
    if (!this.material) return
    this.iterationTarget = Math.min(FRACTAL_MAX_ITERATIONS, Math.max(1, iterations))
    if (this.iterationCurrent === null) this.applyIterations(this.iterationTarget)
  }

  private applyIterations = (iterations: number): void => {
    this.iterationCurrent = iterations
    this.familyMeshes.forEach(({ material }) => {
      material.uniforms.uMaxIter!.value = iterations
    })
  }

  /**
   * Switches to another fractal family (the Type picker): its shader replaces the current one, and the shape starts over on the new
   * family's tour at the Morph slider's position, since a point of one family's parameter plane means nothing in another's.
   */
  private setFamily(family: FractalFamily): void {
    this.family = family
    const incoming = this.familyMeshes.get(family)
    const current = this.mesh
    if (incoming && current && incoming !== current) {
      // Over the Crossfade Duration the old type keeps drawing underneath and the new one fades in over it (see stepFamilyFade).
      // A switch in the middle of a fade drops the older picture: the one on screen becomes the one fading out.
      if (this.outgoing && this.outgoing !== incoming) this.outgoing.visible = false
      this.outgoing = null
      if (getParticleCrossfadeDurationMs() > 0) {
        current.material.uniforms.uOpacity!.value = 1
        current.material.transparent = false
        current.renderOrder = 0
        this.outgoing = current
        incoming.material.transparent = true
        incoming.material.uniforms.uOpacity!.value = 0
        this.familyFade = 0
      } else {
        current.visible = false
        incoming.material.transparent = false
        incoming.material.uniforms.uOpacity!.value = 1
      }
      incoming.renderOrder = 1
      incoming.visible = true
      this.mesh = incoming
      this.material = incoming.material
    }
    this.manual = false
    this.manualHopRe = 0
    this.manualHopIm = 0
    this.switcherooHop = 0
    this.isShapePlaced = false
    this.resetDive()
  }

  /** Forgets the zoom point and everything measured around it, so the next frame starts on the shape it is given instead of flying there. */
  private resetDive(): void {
    this.previousFixedPoint = null
    this.previousShapeFixedPoint = null
    this.diveTransit.reset()
    this.zoomTransit = null
    this.lastView = null
    this.viewMotion = null
    this.lastFixed = null
    this.lastEffectiveC = null
    this.massOrient = null
    this.lockOrient = null
    this.lockMassX = 0
    this.lockMassY = 0
    this.lastMeasured = null
    this.hasOrient = false
    // The drift and audio offset on c was in the old family's units; take the new family's at the next frame instead of easing over.
    this.hasStartedLoop = false
  }

  /**
   * Starts a fly from last frame's zoom point to `to` through a copy of the weaker one, when the family has copies and the view is
   * a dive (not zoomed out). Returns false when it cannot, so the caller falls back to pulling out.
   */
  private startZoomTransit(c: Complex, to: FixedPointResult): boolean {
    const { copies } = this.family
    const last = this.lastFixed
    const lastC = this.lastEffectiveC
    if (!copies || !last || !lastC || this.wideBlend > 0.01) return false
    const lastPoint = { re: last.fixedPointX, im: last.fixedPointY }
    const toPoint = { re: to.fixedPointX, im: to.fixedPointY }
    // Plan at last frame's shape, where the old point surely still exists (a jump is often forced by it merging away), holding
    // that shape through the fly; failing that, at this frame's shape.
    // Follows a point from one shape to the other in small steps, since near a merge it moves fast; null if it stops existing.
    const track = (seed: Complex, start: Complex, end: Complex): Complex | null => {
      let point: Complex | null = seed
      for (let step = 1; step <= POLISH_STEPS && point; step++) {
        const k = step / POLISH_STEPS
        const found: Complex | null = copies.polish({ re: start.re + (end.re - start.re) * k, im: start.im + (end.im - start.im) * k }, point)
        point = found && Math.hypot(found.re - point.re, found.im - point.im) < POLISH_REACH ? found : null
      }
      return point
    }
    const toThen = track(toPoint, c, lastC)
    const fromNow = track(lastPoint, lastC, c)
    const options = [
      ...(toThen ? [{ shape: lastC, from: last, target: copies.resultAt(lastC, toThen) }] : []),
      ...(fromNow ? [{ shape: c, from: copies.resultAt(c, fromNow), target: to }] : []),
    ]
    return options.some(({ shape, from, target }) => this.planZoomTransit(copies, shape, from, target))
  }

  private planZoomTransit(copies: FamilyCopies, c: Complex, from: FixedPointResult, to: FixedPointResult): boolean {
    const fromPoint = { re: from.fixedPointX, im: from.fixedPointY }
    const toPoint = { re: to.fixedPointX, im: to.fixedPointY }
    if (Math.hypot(fromPoint.re - toPoint.re, fromPoint.im - toPoint.im) < DIVE_JUMP_MIN_DISTANCE) return false
    const zoomIn = to.lambdaMag < from.lambdaMag
    // The view resumes at the new point's place in the loop, which is frozen during the fly.
    const toLogZoom = -Math.log(to.lambdaMag) * this.loopPeriods * this.loopT
    const toRadius = this.viewRadius * Math.exp(toLogZoom)
    const strong = zoomIn ? fromPoint : toPoint
    const strongRadius = zoomIn ? this.shownRadius : toRadius
    const chain = findChain(copies, c, strong, zoomIn ? toPoint : fromPoint, CHAIN_ON_SCREEN * strongRadius)
    if (!chain) return false
    const start = this.viewMotion
    if (!start) return false
    const weak = zoomIn ? to : from
    this.zoomTransit = new ZoomTransit({ zoomIn, chain, strong, start, weakSwirl: weak.lambdaArg / Math.log(weak.lambdaMag) })
    this.zoomTransitC = c
    this.zoomTransitFixed = to
    const koenigsSource = zoomIn ? from : to
    this.zoomTransitKoenigs = { k2: koenigsSource.koenigs2, k3: koenigsSource.koenigs3 }
    this.logZoom = toLogZoom
    return true
  }

  // How fast the tour may glide here (1 is normal): slower near the family's explosion, by how fast the log-distance to it changes.
  private tourPace(position: number): number {
    const { explosion } = this.family
    if (!explosion) return 1
    const distanceAt = (at: number): number => {
      const c = tourPoint(this.family.tour, at)
      return Math.hypot(c.re + this.shapeOffset.re - explosion.shape.re, c.im + this.shapeOffset.im - explosion.shape.im)
    }
    const distance = distanceAt(position)
    const logChange = Math.abs(Math.log(distanceAt(position + PACE_PROBE) + 1e-12) - Math.log(distanceAt(position - PACE_PROBE) + 1e-12))
    const sensitivity = Math.max(logChange / (2 * PACE_PROBE), 1e-9)
    const pace = (PACE_LOG_RATE / sensitivity) * (1 + (distance / explosion.window) ** 2)
    return Math.max(PACE_MIN, Math.min(1, pace))
  }

  // Keeps last frame's view of the zoom point and how fast it was changing, for a fly to carry on from. A wrap or a jump between frames
  // is not motion, so a rate that large reads as standing still.
  private trackViewMotion(dt: number, view: View): void {
    const last = this.lastView
    this.lastView = view
    if (!last || dt <= 0) return
    const rate = (change: number, limit: number): number => (Math.abs(change) < limit ? change / dt : 0)
    this.viewMotion = {
      ...view,
      radiusRate: rate(Math.log(view.radius / last.radius), MAX_VIEW_LOG_STEP),
      angleRate: rate(Math.atan2(Math.sin(view.angle - last.angle), Math.cos(view.angle - last.angle)), MAX_VIEW_ANGLE_STEP),
      iterOffsetRate: rate(view.iterOffset - last.iterOffset, MAX_VIEW_ITER_STEP),
    }
  }

  // How much faster or slower than the base pace the loop runs, so families with much bigger or smaller multipliers than z^2 + c keep its
  // zoom speed (see FractalFamily.referenceMultiplier). Uses last frame's multiplier: this frame's depends on the shape it is about to step.
  // 1, or for a Type whose dive settles in the wide views (diveSettlesWide), easing from 1 at the seam zone's Scale to 0 at the settled one.
  private wideDiveFactor(): number {
    if (!this.family.diveSettlesWide || !this.hasViewRadius) return 1
    const { wholeSetRadius } = this.family
    const still = Math.log(scaleToRadius(SCALE_SETTLED, wholeSetRadius))
    const diving = Math.log(scaleToRadius(SCALE_SEAM, wholeSetRadius))
    const k = Math.max(0, Math.min(1, (Math.log(this.viewRadius) - still) / (diving - still)))
    return k * k * (3 - 2 * k)
  }

  private zoomRateFactor(): number {
    const { referenceMultiplier } = this.family
    if (referenceMultiplier === undefined || this.lastLambdaMag <= 1) return 1
    const factor = Math.log(referenceMultiplier) / Math.log(this.lastLambdaMag)
    return Math.max(ZOOM_RATE_MIN_FACTOR, Math.min(ZOOM_RATE_MAX_FACTOR, factor))
  }

  private targetViewRadius(): number {
    return scaleToRadius(this.sections.user.scaleFactor.value / SCALE_UNITS_PER_SLIDER_STEP, this.family.wholeSetRadius)
  }

  /**
   * Jumps to the config's Type, shape and Scale instead of easing there. For a layer coming back from hidden, where the glide from its old
   * look would show; with nothing changed the dive carries on where it was.
   */
  settle(): void {
    this.syncFamily()
    this.dropOutgoing()
    this.familyFade = 1
    if (this.material) {
      this.material.transparent = false
      this.material.uniforms.uOpacity!.value = 1
    }
    this.cycloneAmount = window.config.effects.cyclone.value ? 1 : 0
    // Never drawn yet: the first update places everything itself.
    if (!this.hasViewRadius) return

    const { tour, lockLayout } = this.sections.fractal
    if (tour.value !== this.lastTourValue) {
      this.manual = false
      this.switcherooHop = 0
      this.lastTourValue = tour.value
    }
    const radius = this.targetViewRadius()
    const isSameView = Math.abs(Math.log(radius / this.viewRadius)) < SETTLED_LOG_RADIUS && !this.diveTransit.active && !this.zoomTransit
    this.viewRadius = radius
    this.wideBlend = radius > this.family.seamSafeRadius ? 1 : 0
    const isSameShape = this.settleShape()
    if (isSameView && isSameShape) return
    this.lockAmount = lockLayout.value ? 1 : 0
    this.loopProgress = 0
    this.lastWrapIndex = 0
    this.logZoom = 0
    this.spinAngle = 0
    this.resetDive()
  }

  /** Puts the shape on its target. Returns whether it was already there. */
  private settleShape(): boolean {
    if (this.manual) {
      const re = this.manualHomeRe + this.manualHopRe
      const im = this.manualHomeIm + this.manualHopIm
      const wasThere = re === this.manualRe && im === this.manualIm
      this.manualRe = re
      this.manualIm = im
      this.manualVelocityRe = 0
      this.manualVelocityIm = 0
      return wasThere
    }
    // After a Type change the next update places the tour.
    if (!this.isShapePlaced) return false
    const target = this.currentTourTarget()
    const isThere = this.tourGlider.position === target
    this.tourGlider.reset(target)
    return isThere
  }

  private syncFamily(): void {
    const family = getFractalFamily(this.sections.fractal.family.value)
    if (family !== this.family) this.setFamily(family)
  }

  private dropOutgoing(): void {
    if (!this.outgoing) return
    this.outgoing.visible = false
    this.outgoing = null
  }

  /**
   * Moves a Type crossfade along. The picture fading out keeps its own shape (its c, fixed point and orientation) but takes the shared
   * zoom, spin, palette and effects from the new one, so it keeps moving with the music while it fades instead of freezing.
   */
  private stepFamilyFade(dt: number): void {
    if (!this.outgoing || !this.material) return
    const crossfadeMs = getParticleCrossfadeDurationMs()
    // The first frame of a new type compiles its shader, which can take a while: cap the step so the fade does not jump past it.
    this.familyFade = crossfadeMs > 0 ? Math.min(1, this.familyFade + Math.min(dt, FAMILY_FADE_MAX_STEP_SECONDS) * 1000 / crossfadeMs) : 1
    if (this.familyFade >= 1) {
      this.dropOutgoing()
      this.material.transparent = false
      this.material.uniforms.uOpacity!.value = 1
      return
    }
    const { uniforms } = this.material
    const outgoing = this.outgoing.material.uniforms
    SHARED_UNIFORMS.forEach((name) => {
      const value = uniforms[name]!.value as unknown
      if (value instanceof THREE.Vector2) (outgoing[name]!.value as THREE.Vector2).copy(value)
      else if (value instanceof THREE.Matrix3) (outgoing[name]!.value as THREE.Matrix3).copy(value)
      else outgoing[name]!.value = value
    })
    const t = this.familyFade
    uniforms.uOpacity!.value = t * t * (3 - 2 * t)
  }

  private emaTowards(current: number, target: number, dtSeconds: number): number {
    const k = 1 - Math.pow(0.5, dtSeconds / EMA_HALF_LIFE_SECONDS)
    return current + (target - current) * k
  }

  // Switches the shape to a manual point in the c plane (clamped to the shape pad's map). The shape heads
  // there at a Speed-based rate, also while the pointer is dragging, rather than snapping to it. Only the first shape a Type draws starts
  // on the point: there is nothing on screen to glide from.
  setShape(re: number, im: number): void {
    // The pad may pick a shape while the layer is hidden and not updating, right after a Type change: take the new type first, so the
    // shape lands in its plane and the next update keeps it.
    this.syncFamily()
    // A pick is newer than a Morph value the next update has not seen (a look put back with its shape), so that must not hand the shape back.
    this.lastTourValue = this.sections.fractal.tour.value
    if (!this.manual) {
      const current = tourPoint(this.family.tour, this.tourGlider.position)
      this.manualRe = current.re
      this.manualIm = current.im
      this.manualVelocityRe = 0
      this.manualVelocityIm = 0
      this.manual = true
    }
    const { mapView } = this.family
    this.manualHomeRe = Math.max(mapView.reMin, Math.min(mapView.reMax, re))
    this.manualHomeIm = Math.max(mapView.imMin, Math.min(mapView.imMax, im))
    this.manualHopRe = 0
    this.manualHopIm = 0
  }

  // Hands the shape back to the Morph slider's tour, rejoining it at the nearest point to where we are.
  clearShape(): void {
    if (!this.manual) return
    this.manual = false
    let bestPosition = 0
    let bestDistance = Number.POSITIVE_INFINITY
    const { tour } = this.family
    for (let position = 0; position <= tour.length - 1; position += 0.05) {
      const point = tourPoint(tour, position)
      const distance = Math.hypot(point.re - this.manualRe, point.im - this.manualIm)
      if (distance < bestDistance) {
        bestDistance = distance
        bestPosition = position
      }
    }
    this.tourGlider.reset(bestPosition)
    this.tourGlider.retarget()
    this.switcherooHop = 0
  }

  /**
   * The point picked by hand, or null on the tour. A new Type or Morph value hands the shape back at the next update, which a hidden layer
   * does not get, so those count here already: the point must not be stored with them.
   */
  getManualShape(): Complex | null {
    const { family, tour } = this.sections.fractal
    const isHandedBack = getFractalFamily(family.value) !== this.family || tour.value !== this.lastTourValue
    return this.manual && !isHandedBack ? { re: this.manualHomeRe, im: this.manualHomeIm } : null
  }

  // The shape's current c (before the small drift and audio offsets), whether it is manual, and the
  // current palette hue and saturation so the shape pad can match the visualizer's colors.
  getShape(): JuliaShape {
    const manual = this.getManualShape()
    // Home is the value a preset stores: the point you picked in manual mode, the Morph slider's own spot on the tour (no hop).
    const home = manual ?? tourPoint(this.family.tour, sliderToPath(this.family, getShapePosition(this.sections.fractal.tour)))
    // The shape trails its target: in manual mode that is where the pointer last put it (plus any
    // Switcheroo hop), on the tour it is the Morph slider's point plus the hop.
    const target = manual ? { re: manual.re + this.manualHopRe, im: manual.im + this.manualHopIm } : tourPoint(this.family.tour, this.currentTourTarget())
    // Never drawn yet, it starts at home.
    const now = this.hasShape ? { re: this.shapeRe, im: this.shapeIm } : home
    return {
      re: now.re,
      im: now.im,
      manual: manual !== null,
      hue: this.huePhase,
      saturation: getDisplayedColor().saturation,
      targetRe: target.re,
      targetIm: target.im,
      homeRe: home.re,
      homeIm: home.im,
    }
  }

  // Shows the Morph slider where a Switcheroo hop has the shape headed, beside the slider's own thumb (which stays on the stored value),
  // and where the shape actually is while it glides there (slowly near Bouquet's 1/e), to the slider's step. Only on the tour; in manual
  // mode the slider is not what steers the shape.
  private publishTourGhost(): void {
    const { tour } = this.sections.fractal
    const hopped = !this.manual && this.switcherooHop !== 0
    const along = pathToSlider(this.family, this.currentTourTarget())
    ghostStore.set(TOUR_GHOST, hopped ? tour.min + along * (tour.max - tour.min) : null)
    const decimals = Math.max(0, Math.ceil(-Math.log10(tour.step)))
    const now = Number((tour.min + pathToSlider(this.family, this.tourGlider.position) * (tour.max - tour.min)).toFixed(decimals))
    ghostStore.set(TOUR_CURRENT, this.manual || now === Number(tour.value.toFixed(decimals)) ? null : now)
  }

  /** Clears the Morph ghosts while the layer is hidden: `update` stops running then, so nothing else would take them down. */
  clearTourGhost(): void {
    ghostStore.set(TOUR_GHOST, null)
    ghostStore.set(TOUR_CURRENT, null)
  }

  private currentTourTarget(): number {
    const last = this.family.tour.length - 1
    return Math.max(0, Math.min(last, sliderToPath(this.family, getShapePosition(this.sections.fractal.tour)) + this.switcherooHop))
  }

  private hopManualShape(speed: number): void {
    const hopDistance = switcherooHopPoints(speed, this.family.switcherooHopScale) * MANUAL_HOP_DISTANCE_PER_TOUR_POINT * this.family.parameterScale
    const maxRadius = hopDistance * SWITCHEROO_MAX_HOPS
    const targetRe = this.manualHomeRe + this.manualHopRe
    const targetIm = this.manualHomeIm + this.manualHopIm
    // Prefer hopping to a point on the same side of the set boundary as the chosen point (connected
    // shapes stay connected, dust stays dust); if none turns up, take any nearby point so it still hops.
    const { mapView, parameterInSet } = this.family
    const homeInside = parameterInSet({ re: this.manualHomeRe, im: this.manualHomeIm })
    for (const requireSameSide of [true, false]) {
      for (let attempt = 0; attempt < 24; attempt++) {
        const angle = Math.random() * Math.PI * 2
        const candidateRe = targetRe + Math.cos(angle) * hopDistance
        const candidateIm = targetIm + Math.sin(angle) * hopDistance
        const inView = candidateRe > mapView.reMin && candidateRe < mapView.reMax
          && candidateIm > mapView.imMin && candidateIm < mapView.imMax
        const nearHome = Math.hypot(candidateRe - this.manualHomeRe, candidateIm - this.manualHomeIm) <= maxRadius
        if (!inView || !nearHome) continue
        if (requireSameSide && parameterInSet({ re: candidateRe, im: candidateIm }) !== homeInside) continue
        this.manualHopRe = candidateRe - this.manualHomeRe
        this.manualHopIm = candidateIm - this.manualHomeIm
        return
      }
    }
  }

  // Chases the target (the chosen point plus any Switcheroo hop) at a Speed-based rate, including while
  // you drag: the shape trails the pointer instead of snapping to it. The velocity is smoothed and eased
  // out near the target, and a far target speeds the chase up so it never takes longer than the cap.
  private stepManualShape(speed: number, dt: number): Complex {
    const targetRe = this.manualHomeRe + this.manualHopRe
    const targetIm = this.manualHomeIm + this.manualHopIm
    const offsetRe = targetRe - this.manualRe
    const offsetIm = targetIm - this.manualIm
    const distance = Math.hypot(offsetRe, offsetIm)
    if (distance < 1e-6) {
      this.manualRe = targetRe
      this.manualIm = targetIm
      this.manualVelocityRe = 0
      this.manualVelocityIm = 0
      return { re: this.manualRe, im: this.manualIm }
    }
    const rate = Math.max(MANUAL_C_UNITS_PER_SEC_PER_SPEED * this.family.parameterScale * Math.max(SHAPE_MIN_SPEED, speed), distance / SHAPE_MAX_TRANSITION_SECONDS)
    const desiredSpeed = rate * Math.min(1, distance / Math.max(1e-6, rate * SHAPE_EASE_SECONDS))
    const smoothing = 1 - Math.pow(0.5, dt / SHAPE_VELOCITY_HALF_LIFE_SECONDS)
    this.manualVelocityRe += ((offsetRe / distance) * desiredSpeed - this.manualVelocityRe) * smoothing
    this.manualVelocityIm += ((offsetIm / distance) * desiredSpeed - this.manualVelocityIm) * smoothing
    const stepRe = this.manualVelocityRe * dt
    const stepIm = this.manualVelocityIm * dt
    // Land on the target instead of overshooting it.
    if (Math.hypot(stepRe, stepIm) >= distance) {
      this.manualRe = targetRe
      this.manualIm = targetIm
      this.manualVelocityRe = 0
      this.manualVelocityIm = 0
    } else {
      this.manualRe += stepRe
      this.manualIm += stepIm
    }
    return { re: this.manualRe, im: this.manualIm }
  }

  /** Tilts the view by `angle`, in radians clockwise, on top of the bearing Rotation turns (the People tab's Lean). Applied on the next update. */
  setLean(angle: number): void {
    this.lean = angle
  }

  /** Moves the center by (`x`, `y`), in -1..1 from the middle of the screen with y up, on top of the steering (the People tab's Tunnel). Applied on the next update. */
  setTunnel(x: number, y: number): void {
    this.tunnel.x = x / 2
    this.tunnel.y = y / 2
  }

  // Where the steering has actually got to, in the camera pad's units (the pad shows the target instantly;
  // this trails it).
  getSteerPosition(): { x: number; y: number } {
    const steerScale = CAMERA_STEER_SCREEN_FRACTION_PER_PAD_UNIT
    return { x: this.steerX / steerScale, y: -this.steerY / steerScale }
  }

  update(deltaTime: number, audioData: AudioSnapshot): void {
    if (!this.material) return
    const dt = deltaTime / 1000
    this.syncFamily()
    if (this.iterationCurrent !== null && this.iterationCurrent !== this.iterationTarget) {
      this.applyIterations(stepToward(this.iterationCurrent, this.iterationTarget, ITERATION_STEP_PER_SECOND * dt))
    }

    const bands = audioData.bands
    const bassRaw = (bands[0] ?? 0) / 255
    const trebleRaw = (bands[bands.length - 1] ?? 0) / 255
    this.smoothBass = this.emaTowards(this.smoothBass, bassRaw, dt)
    this.smoothTreble = this.emaTowards(this.smoothTreble, trebleRaw, dt)

    // Continuously-evolving target offset from slow autonomous drift + audio -- only ever
    // committed into the render at a loop wrap, never used mid-loop (see field comment above).
    // How much the fractal is moving, 0 at Speed 0 up to 1 at the default Speed. The slow drifts that change the picture on
    // their own (the shape's circling drift, the hue drift, the pulls that tidy up the zoom) all run at this pace, so at Speed 0
    // nothing changes: the picture stays exactly the same, and switching Type and back finds it as it was.
    const motion = Math.max(0, Math.min(1, this.sections.user.speed.value / SPEED_DEFAULT))
    this.driftPhase += dt * C_DRIFT_SPEED * motion
    // In the family's own parameter units (see FractalFamily.parameterScale).
    const { parameterScale } = this.family
    const targetOffsetX = (Math.cos(this.driftPhase) * C_DRIFT_RADIUS + this.smoothBass * BASS_C_INFLUENCE) * parameterScale
    const targetOffsetY = (Math.sin(this.driftPhase * 1.3) * C_DRIFT_RADIUS + this.smoothTreble * TREBLE_C_INFLUENCE) * parameterScale

    const peakValue = audioData.beat.value
    const energyTarget = (audioData.energyAverage + audioData.energy) / 2
    const kEnergy = 1 - Math.pow(0.5, dt / ENERGY_EMA_HALF_LIFE_SECONDS)
    this.smoothEnergy += (energyTarget - this.smoothEnergy) * kEnergy

    const musicSpeedMultiplier = Math.min(
      MAX_SPEED_MULTIPLIER,
      1 + this.smoothEnergy * ENERGY_SPEED_GAIN + peakValue * PEAK_SPEED_BOOST,
    )
    const { speed, rotationSpeed } = this.sections.user
    const effects = window.config.effects

    // Wob Wob: like Hopalong's backward jerk on a beat, the zoom recoils (briefly reverses) while the peak decays.
    const wobWobFactor = effects.wobWob.value ? 1 - WOBWOB_RECOIL * peakValue : 1
    const progressDelta = BASE_LOOP_SPEED * (speed.value / SPEED_DEFAULT) * musicSpeedMultiplier * wobWobFactor * this.zoomRateFactor() * (this.family.loopPace ?? 1) * this.measuredPace * (LOOP_PERIODS / this.loopPeriods) * this.wideDiveFactor() * dt
    this.loopProgress += progressDelta
    this.periodsThisFrame = progressDelta * this.loopPeriods
    // A drag on the Rotation dial turns the view by the difference at once; the speed carries on from there.
    const { isLeaving } = this.sections
    const turn = isLeaving ? 0 : this.headingFollower.takeTurn(this.rotation)
    this.rotation = (this.rotation + turn + rotationSpeed.value * userConfig.rotationSpeed_RAD_PER_SEC_PER_UNIT * dt) % (Math.PI * 2)
    if (!isLeaving) userHeading.report(this.rotation)

    // During a fly the new point's dive runs on without wrapping (loopT past 1), so the fly can hand over to it mid-motion; the wrap
    // it skipped happens on the first frame after, seamlessly as always.
    const wrapIndex = this.zoomTransit ? this.lastWrapIndex : Math.floor(this.loopProgress)
    const wrapped = !this.hasStartedLoop || wrapIndex !== this.lastWrapIndex
    const wrapSteps = this.hasStartedLoop ? wrapIndex - this.lastWrapIndex : 0
    this.lastWrapIndex = wrapIndex
    this.loopT = this.loopProgress - wrapIndex

    if (wrapped) {
      if (this.hasStartedLoop) {
        const stepX = (targetOffsetX - this.loopOffsetX) * WRAP_C_LERP_FACTOR
        const stepY = (targetOffsetY - this.loopOffsetY) * WRAP_C_LERP_FACTOR
        const stepLength = Math.hypot(stepX, stepY)
        const maxStep = MAX_C_STEP_PER_WRAP * parameterScale
        const limit = stepLength > maxStep ? maxStep / stepLength : 1
        this.loopOffsetX += stepX * limit
        this.loopOffsetY += stepY * limit
      } else {
        this.loopOffsetX = targetOffsetX
        this.loopOffsetY = targetOffsetY
      }
      this.hasStartedLoop = true
    }

    // A fresh beat is the peak crossing the threshold upward; several effects key off it.
    const freshBeat = audioData.beat.fresh

    // Moving the Morph slider hands the shape back to the tour.
    const tourValue = this.sections.fractal.tour.value
    if (this.lastTourValue !== null && tourValue !== this.lastTourValue) this.clearShape()
    this.lastTourValue = tourValue

    // Scale sets the view's starting radius; ease it in log space so dragging the slider glides.
    const targetRadius = this.targetViewRadius()
    if (!this.hasViewRadius) {
      this.viewRadius = targetRadius
      this.hasViewRadius = true
    } else if (this.diveTransit.active) {
      const peak = Math.max(targetRadius, scaleToRadius(SCALE_WHOLE_SET, this.family.wholeSetRadius))
      this.viewRadius = this.diveTransit.step(dt, targetRadius, peak, this.shownRadius)
    } else {
      const kRadius = 1 - Math.pow(0.5, dt / RADIUS_HALF_LIFE_SECONDS)
      this.viewRadius = Math.exp(Math.log(this.viewRadius) + (Math.log(targetRadius) - Math.log(this.viewRadius)) * kRadius)
    }
    const kWide = 1 - Math.pow(0.5, dt / WIDE_BLEND_HALF_LIFE_SECONDS)
    this.wideBlend += ((this.viewRadius > this.family.seamSafeRadius ? 1 : 0) - this.wideBlend) * kWide

    // Switcheroo: on each beat, hop to a neighboring look and hold it until the next beat; the shape glides
    // there at the Speed-based rate. On the tour that is a few points along it (a random direction, bounded
    // around the slider's home position); in manual mode it is a short step in the c plane on the same side of
    // the Mandelbrot boundary as the point you chose, bounded around that point.
    let baseC: Complex
    // While a transit pulls out, the shape waits where it was and carries on from there once the new point takes over.
    const shapeDt = this.diveTransit.held || this.zoomTransit ? 0 : dt
    if (!this.manual) {
      if (!effects.switcheroo.value) {
        this.switcherooHop = 0
      } else if (freshBeat) {
        const hopPoints = switcherooHopPoints(speed.value, this.family.switcherooHopScale)
        const direction = Math.random() < 0.5 ? -hopPoints : hopPoints
        const next = this.switcherooHop + direction
        this.switcherooHop = Math.abs(next) > hopPoints * SWITCHEROO_MAX_HOPS ? this.switcherooHop - direction : next
      }
      const targetTourPosition = this.currentTourTarget()
      if (!this.isShapePlaced) this.tourGlider.reset(targetTourPosition)
      const tourPosition = this.tourGlider.step(targetTourPosition, SHAPE_POINTS_PER_SEC_PER_SPEED * Math.max(SHAPE_MIN_SPEED, speed.value), shapeDt, (at) => this.tourPace(at))
      baseC = tourPoint(this.family.tour, tourPosition)
    } else {
      if (!effects.switcheroo.value) {
        this.manualHopRe = 0
        this.manualHopIm = 0
      } else if (freshBeat) {
        this.hopManualShape(speed.value)
      }
      if (!this.isShapePlaced) this.settleShape()
      baseC = this.stepManualShape(speed.value, shapeDt)
    }
    this.isShapePlaced = true
    this.publishTourGhost()
    this.shapeRe = baseC.re
    this.shapeIm = baseC.im
    this.hasShape = true
    const offset = this.family.shapeOffset?.(baseC, { re: this.loopOffsetX, im: this.loopOffsetY }) ?? { re: this.loopOffsetX, im: this.loopOffsetY }
    let effectiveCx = baseC.re + offset.re
    let effectiveCy = baseC.im + offset.im
    this.shapeOffset = offset
    let fixed = this.diveTransit.held?.fixed ?? this.family.fixedPoint({ re: effectiveCx, im: effectiveCy }, this.previousFixedPoint)
    const jump = this.previousFixedPoint === null ? 0 : Math.hypot(fixed.fixedPointX - this.previousFixedPoint.re, fixed.fixedPointY - this.previousFixedPoint.im)
    const jumped = jump > Math.max(DIVE_JUMP_MIN_DISTANCE, DIVE_JUMP_RADII * this.shownRadius) && this.shownRadius < TRANSIT_RELEASE_RADIUS
    if (jumped && !this.zoomTransit && this.lastFixed && this.lastEffectiveC && !this.startZoomTransit({ re: effectiveCx, im: effectiveCy }, fixed)) {
      if (this.diveTransit.canStart()) this.diveTransit.start(this.viewRadius, this.lastEffectiveC, this.lastFixed)
    }
    if (this.zoomTransit) {
      effectiveCx = this.zoomTransitC!.re
      effectiveCy = this.zoomTransitC!.im
      fixed = this.zoomTransitFixed!
    }
    const held = this.diveTransit.held
    if (held) {
      effectiveCx = held.c.re
      effectiveCy = held.c.im
      fixed = held.fixed
    }
    this.lastFixed = fixed
    this.lastEffectiveC = { re: effectiveCx, im: effectiveCy }
    const { fixedPointX, fixedPointY, lambdaMag, lambdaArg, koenigs2, koenigs3 } = fixed
    this.previousFixedPoint = { re: fixedPointX, im: fixedPointY }
    this.lastLambdaMag = lambdaMag

    // Spin and zoom are carried as running totals instead of being recomputed from the current shape. Recomputing
    // (angle = -t * arg(lambda), radius = |lambda|^-t) made the whole view swing and the zoom lurch whenever c changed
    // mid-loop, since lambda depends on c. Integrating means a shape change only alters the future rate. At a wrap we
    // add back exactly one loop's worth with the current lambda, which keeps the picture continuous there
    // (self-similarity makes t = 1 and t = 0 the same view).
    // One self-similarity period deeper, the picture is the same one turned by arg(lambda): the zoom point is the
    // center of a spiral. With Lock Layout on (the default), the view turns with the spiral as it zooms, so the
    // black area keeps its place on screen and the detail swirls around the center as it streams out. Off, the view
    // zooms straight in without turning: nothing swirls, the layout turns with the spiral instead, and the turn a
    // seamless wrap needs happens all at once at the wrap, where self-similarity hides it.
    const spinPerLoop = lambdaArg * this.loopPeriods
    const logZoomPerLoop = Math.log(lambdaMag) * this.loopPeriods
    // Where the dive barely zooms (|lambda| near 1, Bouquet's last stretch), locking would turn the view a full spiral turn per
    // loop to hold a black side the frame does not have, so the lock fades out there and the view dives straight.
    const lockReach = Math.max(0, Math.min(1, (lambdaMag - LOCK_MIN_LAMBDA) / (LOCK_FULL_LAMBDA - LOCK_MIN_LAMBDA)))
    const lockTarget = this.sections.fractal.lockLayout.value ? lockReach : 0
    this.lockAmount += (lockTarget - this.lockAmount) * (1 - Math.pow(0.5, dt / LOCK_HALF_LIFE_SECONDS))
    // The dive's part fades out as the view widens; the zoomed-out views' turn is set below, from the breathing zoom.
    const diveWeight = 1 - this.wideBlend
    this.spinAngle += diveWeight * (-spinPerLoop * this.lockAmount * progressDelta + wrapSteps * spinPerLoop)
    // Locked, ease the turn back to where an unchanged shape would have it (slowly, since a shape change leaves it off by a little).
    const canonicalSpin = -spinPerLoop * this.loopT * this.lockAmount
    const lockPull = this.lockAmount * diveWeight * (1 - Math.pow(0.5, (dt * motion) / SPIN_PULL_HALF_LIFE_SECONDS))
    this.spinAngle += angleBetween(this.spinAngle, canonicalSpin) * lockPull
    this.logZoom += -logZoomPerLoop * progressDelta + wrapSteps * logZoomPerLoop
    // A gentle pull back toward where an unchanged shape would have the zoom, so repeated shape changes
    // can't walk the zoom depth away from the range where the zoom coordinate is accurate.
    this.logZoom += (-logZoomPerLoop * this.loopT - this.logZoom) * (1 - Math.pow(0.5, (dt * motion) / ZOOM_PULL_HALF_LIFE_SECONDS))
    // The next loop's length is picked at the wrap, after the outgoing loop's zoom and turn were added back above.
    if (wrapped) this.loopPeriods = loopPeriodsFor(fixedPointX, fixedPointY, lambdaMag, this.viewRadius)

    this.huePhase += HUE_DRIFT_PER_SEC * dt * motion
    if (freshBeat && effects.colorShift.value) this.huePhase += HUE_PEAK_JUMP

    // Shockwave: a ripple expanding from the fixed point on every beat (the Frequency HUD picks which bands count).
    if (effects.shockwave.value && freshBeat) {
      this.shockAge = 0
      this.shockRadius = 0
    }
    let shockStrength = 0
    if (this.shockAge >= 0) {
      this.shockAge += dt
      // Integrated, not age * speed, because the beat term decays while the ring is out.
      this.shockRadius += dt * (SHOCKWAVE_BASE_SPEED + speed.value / 15 + peakValue * SHOCKWAVE_BEAT_SPEED_GAIN)
      if (this.shockRadius > SHOCKWAVE_MAX_RADIUS) this.shockAge = -1
      else shockStrength = 1 - this.shockRadius / SHOCKWAVE_MAX_RADIUS
    }

    // Glow: Hopalong drives bloom opacity with peak value * peak energy.
    const glow = effects.glow.value ? Math.min(1, (peakValue * audioData.beat.energy) / GLOW_ENERGY_REFERENCE) : 0

    // Steering: the convergence point moves toward where the camera pad / mouse points (pad y grows downward,
    // the shader's offset y grows upward, hence the flip). The shift is in normalized frame space, so it
    // steers the dive without breaking the self-similar loop.
    const range = this.sections.user.sway.value
    const pad = window.getVirtualCameraPosition?.() ?? { x: 0, y: 0 }
    const padX = Math.max(-range, Math.min(range, pad.x))
    const padY = Math.max(-range, Math.min(range, pad.y))
    const steerScale = CAMERA_STEER_SCREEN_FRACTION_PER_PAD_UNIT
    const kSteer = 1 - Math.pow(0.5, dt / STEER_EMA_HALF_LIFE_SECONDS)
    this.steerX += (padX * steerScale - this.steerX) * kSteer
    this.steerY += (-padY * steerScale - this.steerY) * kSteer

    const uniforms = this.material.uniforms
    // A family with a camera is steered by turning the camera's travel, not by shifting the center (the Tunnel still shifts it).
    const { camera } = this.family
    if (camera) {
      if (this.orbitCameraFamily !== this.family || !this.orbitCamera) this.orbitCamera = camera.start()
      const full = steerScale * CAMERA_STEER_FULL_PAD
      this.cameraSteer = { x: Math.max(-1, Math.min(1, this.steerX / full)), y: Math.max(-1, Math.min(1, this.steerY / full)) }
      this.orbitCamera = camera.step(this.orbitCamera, this.periodsThisFrame, this.cameraSteer.x, this.cameraSteer.y)
      ;(uniforms.uCamera!.value as THREE.Matrix3).fromArray(this.orbitCamera)
    }
    this.orbitCameraFamily = this.family
    uniforms.uCenterOffset!.value.set((camera ? 0 : this.steerX) + this.tunnel.x, (camera ? 0 : this.steerY) + this.tunnel.y)
    // Breathing zoom for wide views: dive in and back out over one loop (seamless without self-similarity),
    // never past the radius where the shader's series blend begins. The iteration offset tracks the zoom depth.
    const lnLambda = Math.log(lambdaMag)
    // The dive and the orient turn both settle to nothing as the view widens from the seam-safe radius to the
    // whole set, so the widest Scale is a fixed full-frame picture of the Julia set.
    const { seamSafeRadius } = this.family
    // A Type that loops at every Scale (seamSafeRadius infinite) never widens into the breathing zoom.
    const wideFraction = Number.isFinite(seamSafeRadius)
      ? Math.max(0, Math.min(1, Math.log(this.viewRadius / seamSafeRadius) / Math.log(scaleToRadius(SCALE_SETTLED, this.family.wholeSetRadius) / seamSafeRadius)))
      : 0
    const settle = 1 - wideFraction * wideFraction * (3 - 2 * wideFraction)
    const breathDepth = settle * Math.min(logZoomPerLoop, Math.max(0, Math.log(this.viewRadius / Math.max(seamSafeRadius * WIDE_DIVE_FLOOR_FACTOR, SERIES_BLEND_START_RADIUS))))
    const breathZoom = -breathDepth * 0.5 * (1 - Math.cos(Math.PI * 2 * this.loopT))
    // Locked, the breathing zoom turns with the spiral too, there and back, so the black area keeps its place.
    const breathSpin = (lambdaArg / lnLambda) * breathZoom * this.lockAmount
    const breathIterOffset = -breathZoom / lnLambda
    const blend = this.wideBlend
    // Zoomed out, the turn follows the breathing zoom's (none unlocked), so zooming out always ends at the same orientation
    // and zooming back in starts a dive from there. It eases in as the view widens, so a Scale change never jumps, and is
    // exact once fully zoomed out. The uniform is the angle itself, never a scaled one, so wrapping it changes nothing.
    const wideSpinPull = blend >= WIDE_EXACT_BLEND ? 1 : blend * (1 - Math.pow(0.5, dt / WIDE_SPIN_PULL_HALF_LIFE_SECONDS))
    this.spinAngle += angleBetween(this.spinAngle, breathSpin) * wideSpinPull
    this.spinAngle = Math.atan2(Math.sin(this.spinAngle), Math.cos(this.spinAngle))
    uniforms.uWStart!.value = this.viewRadius
    uniforms.uIterOffset!.value = this.loopT * this.loopPeriods * (1 - blend) + breathIterOffset * blend
    uniforms.uRotation!.value = this.rotation
    uniforms.uLean!.value = this.lean
    uniforms.uKoenigs2!.value.set(koenigs2.re, koenigs2.im)
    uniforms.uKoenigs3!.value.set(koenigs3.re, koenigs3.im)
    uniforms.uC!.value.set(effectiveCx, effectiveCy)
    uniforms.uFixedPoint!.value.set(fixedPointX, fixedPointY)
    // Diving, turn the shape so its filled region faces down, easing so a shape change (or a flip in which side dominates)
    // turns the view smoothly instead of snapping. It is measured on the shape alone, without the drift and audio
    // offset, so the music does not turn the view. The zoomed-out views use the Type's fixed north instead, the same
    // on every load and through the whole tour.
    const shapeC = { re: baseC.re, im: baseC.im }
    const shapeFixed = this.family.fixedPoint(shapeC, this.previousShapeFixedPoint)
    this.previousShapeFixedPoint = { re: shapeFixed.fixedPointX, im: shapeFixed.fixedPointY }
    const mass = massDirection(this.family, shapeC, shapeFixed)
    if (mass !== null) this.massOrient = mass + Math.PI / 2
    // Locked, follow the black area of the frame being shown instead, measured on the shape alone like the above.
    const { northAngle } = this.family
    if (this.lockOrient === null) this.lockOrient = this.massOrient ?? northAngle
    this.frameMeasureWait -= dt
    if (this.lockAmount > 0.01 && settle > 0.01 && this.frameMeasureWait <= 0) {
      const measuredDt = FRAME_MEASURE_INTERVAL_SECONDS - this.frameMeasureWait
      this.frameMeasureWait = FRAME_MEASURE_INTERVAL_SECONDS
      const diveRadius = this.viewRadius * Math.exp(this.logZoom)
      // The measurement depends only on the frame (the shape, the zoom point and the zoom), never on the view's current turn,
      // so the same frame always gives the same answer and the view settles in one place; reused while the frame is unchanged.
      const sameFrame = this.lastMeasured !== null && this.lastMeasured.cx === effectiveCx && this.lastMeasured.cy === effectiveCy
        && this.lastMeasured.radius === diveRadius && this.lastMeasured.iterations === this.iterationCurrent
      if (!sameFrame) {
        // At the shader's iteration cap (capped for cost), so what is measured as black is what shows as black; a quality tier
        // change eases the cap, the black area with it, and the view follows.
        const maxIter = Math.round(Math.min(FRAME_MAX_ITER, this.iterationCurrent ?? FRAME_MAX_ITER))
        const fresh = frameAxis(this.family, { re: effectiveCx, im: effectiveCy }, fixed, diveRadius, maxIter)
        this.lastMeasured = { cx: effectiveCx, cy: effectiveCy, radius: diveRadius, iterations: this.iterationCurrent, planeAngle: fresh.angle, strength: fresh.strength }
      }
      // Each measurement is a vector (direction and how one-sided) in the lock's own frame: the sampling turns the complex plane by
      // the lock's turn plus the spin, so a plane direction shows on screen at itself minus both, and in the lock's frame (screen plus
      // the lock's turn) at itself minus the spin. The vectors are averaged over about half a second, so the shape changing within
      // each loop averages out instead of making the view twitch; a set on opposite sides cancels out and the view holds.
      const measuredAgo = Math.min(measuredDt, 0.25)
      const lockFrameAngle = this.lastMeasured!.planeAngle - this.spinAngle
      const seen = { strength: this.lastMeasured!.strength }
      const keep = Math.pow(0.5, measuredAgo / LOCK_MASS_HALF_LIFE_SECONDS)
      this.lockMassX = this.lockMassX * keep + seen.strength * Math.cos(lockFrameAngle) * (1 - keep)
      this.lockMassY = this.lockMassY * keep + seen.strength * Math.sin(lockFrameAngle) * (1 - keep)
      const strength = Math.hypot(this.lockMassX, this.lockMassY)
      const follow = Math.max(0, Math.min(1, (strength - FRAME_MIN_STRENGTH) / FRAME_STRENGTH_RAMP))
      // The black area is straight down once the lock's turn is its lock-frame direction plus a quarter turn.
      const target = Math.atan2(this.lockMassY, this.lockMassX) + Math.PI / 2
      this.lockOrient += angleBetween(this.lockOrient, target) * follow * (1 - Math.pow(0.5, measuredAgo / LOCK_ORIENT_HALF_LIFE_SECONDS))
      // With nothing one-sided to follow (no black and no clear set, like Bouquet's Fireworks side), settle slowly on the
      // Type's north instead of keeping whatever turn the last shape left, so the same settings look the same every time.
      if (follow === 0) this.lockOrient += angleBetween(this.lockOrient, northAngle) * (1 - Math.pow(0.5, measuredAgo / LOCK_IDLE_HALF_LIFE_SECONDS))
      this.lockOrient = Math.atan2(Math.sin(this.lockOrient), Math.cos(this.lockOrient))
    }
    const diveOrient = (this.massOrient ?? northAngle) + angleBetween(this.massOrient ?? northAngle, this.lockOrient) * this.lockAmount
    // Between the dive and the zoomed-out views the target mixes the two, and the view eases toward it, so even when the
    // mix flips to the other way round (the black area crossing the side opposite north) the view turns smoothly instead of jumping.
    const targetOrient = northAngle + angleBetween(northAngle, diveOrient) * settle
    if (!this.hasOrient) {
      this.orientAngle = targetOrient
      this.hasOrient = true
    }
    const lockedShown = this.lockAmount * settle
    const shownHalfLife = ORIENT_HALF_LIFE_SECONDS + (LOCKED_SHOWN_HALF_LIFE_SECONDS - ORIENT_HALF_LIFE_SECONDS) * lockedShown
    this.orientAngle += angleBetween(this.orientAngle, targetOrient) * (1 - Math.pow(0.5, dt / shownHalfLife))
    this.orientAngle = Math.atan2(Math.sin(this.orientAngle), Math.cos(this.orientAngle))
    uniforms.uOrient!.value = this.orientAngle
    uniforms.uSpin!.value = this.spinAngle
    uniforms.uLogZoom!.value = this.logZoom * (1 - blend) + breathZoom * blend
    this.shownRadius = this.viewRadius * Math.exp(uniforms.uLogZoom!.value)
    uniforms.uChainLen!.value = 0
    if (this.zoomTransit) {
      const live = { radius: this.shownRadius, angle: this.orientAngle + this.spinAngle, iterOffset: uniforms.uIterOffset!.value as number }
      const frame = this.zoomTransit.step(dt, live)
      const { chain } = this.zoomTransit.plan
      const points = uniforms.uChainPoints!.value as THREE.Vector2[]
      chain.points.forEach((point, k) => points[k]!.set(point.re, point.im))
      uniforms.uChainLen!.value = chain.points.length - 1
      uniforms.uChainOffset!.value.set(frame.centerOffset.re, frame.centerOffset.im)
      uniforms.uSeriesWeight!.value = frame.seriesWeight
      uniforms.uWStart!.value = frame.radius
      uniforms.uLogZoom!.value = 0
      uniforms.uOrient!.value = frame.angle
      uniforms.uSpin!.value = 0
      uniforms.uIterOffset!.value = frame.iterOffset
      const { k2, k3 } = this.zoomTransitKoenigs!
      uniforms.uKoenigs2!.value.set(k2.re, k2.im)
      uniforms.uKoenigs3!.value.set(k3.re, k3.im)
      if (frame.done) this.zoomTransit = null
    }
    // A family with its own shader can ask for values measured on the view being drawn (Nebula's exposure and travel pace).
    const { frameMeasure } = this.family
    const newFamily = this.exposureFamily !== this.family
    this.exposureAge += dt
    if (newFamily || this.exposureAge >= EXPOSURE_MEASURE_SECONDS) {
      const shown = uniforms.uC!.value as THREE.Vector2
      const measured = frameMeasure?.({ re: shown.x, im: shown.y }, uniforms.uIterOffset!.value as number, uniforms.uWStart!.value as number, this.orbitCamera ?? undefined, this.cameraSteer)
      this.exposureTarget = measured?.exposure ?? 1
      this.paceTarget = measured?.pace ?? 1
      this.exposureAge = 0
    }
    // The first frame of a Type takes its values at once; after that they follow.
    this.exposureFamily = this.family
    const exposureShare = newFamily ? 1 : 1 - Math.pow(0.5, dt / EXPOSURE_HALF_LIFE_SECONDS)
    uniforms.uExposure!.value = (uniforms.uExposure!.value as number) + (this.exposureTarget - (uniforms.uExposure!.value as number)) * exposureShare
    this.measuredPace += (this.paceTarget - this.measuredPace) * (newFamily ? 1 : 1 - Math.pow(0.5, dt / PACE_HALF_LIFE_SECONDS))
    this.trackViewMotion(dt, { radius: this.shownRadius, angle: this.orientAngle + this.spinAngle, iterOffset: uniforms.uIterOffset!.value as number })
    uniforms.uHuePhase!.value = this.huePhase
    this.cycloneAmount += ((effects.cyclone.value ? 1 : 0) - this.cycloneAmount) * (1 - Math.pow(0.5, dt / CYCLONE_HALF_LIFE_SECONDS))
    uniforms.uCyclone!.value = this.cycloneAmount
    uniforms.uGlow!.value = glow
    const color = getDisplayedColor()
    uniforms.uSaturation!.value = color.saturation
    uniforms.uPaletteCycles!.value = color.cycles
    uniforms.uPalettePhase!.value = color.phase
    if (color.key !== this.paletteKey) {
      this.paletteKey = color.key
      this.paletteTexture.image.data?.set(color.lut)
      this.paletteTexture.needsUpdate = true
    }
    uniforms.uShockRadius!.value = this.shockRadius
    uniforms.uShockStrength!.value = shockStrength
    this.stepFamilyFade(dt)
  }

  // Draws into the caller's target with the caller's renderer.
  renderTo(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): void {
    if (!this.scene || !this.camera) return
    renderer.setRenderTarget(target)
    renderer.render(this.scene, this.camera)
    renderer.setRenderTarget(null)
    this.warmedFamilies.add(this.family)
  }

  dispose(): void {
    window.removeEventListener('resize', this.onResize)
    this.clearTourGhost()
    this.familyMeshes.forEach(({ material }) => material.dispose())
    this.familyMeshes.clear()
    this.outgoing = null
    this.geometry.dispose()
  }
}
