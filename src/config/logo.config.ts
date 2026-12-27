export const logoConfig = {
  sprite_DEFAULT: 'fractaleye.png',

  threeD_DEFAULT: true, // off is a flat logo that spins in the screen plane
  lean_DEFAULT: true, // leans toward the camera position
  lean_MAX_RADIANS: 0.55, // the lean with the camera at the edge of the largest Sway (about 31 degrees)

  baseHeightFraction: 0.6, // the fraction of the view height the logo fills at Size 1 and no beat

  size_MIN: 0.1,
  size_MAX: 2,
  size_DEFAULT: 0.5, // 1 fills baseHeightFraction of the view
  size_STEP_SIZE: 0.01,

  spinSpeed_MIN: -5, // negative spins the other way
  spinSpeed_MAX: 5,
  spinSpeed_DEFAULT: 0, // 0 is no spin
  spinSpeed_STEP_SIZE: 0.1,

  beatScale: 0.5, // how far a full beat swells the logo (1 would grow it by its own size), while Wob Wob is on

  shake_MIN: 0,
  shake_MAX: 1,
  shake_DEFAULT: 0,
  shake_STEP_SIZE: 0.01,

  // The outline effects around the logo's shape, the same ones as the people's (people.config.ts), all off by default.
  contours_DEFAULT: false,
  shockwave_DEFAULT: false,
  glow_DEFAULT: false,
  disperse_DEFAULT: false,
  contoursDirection_OPTIONS: ['out', 'in'],
  contoursDirection_DEFAULT: 'out',
  // Hundredths of the screen's height, like the people's Reach.
  reach_MIN: 5,
  reach_MAX: 50,
  reach_DEFAULT: 25,
  reach_STEP_SIZE: 1,

  // Single is the logo alone, Zoom the endless zoom into the image (its rate follows the user Speed), and the rest are Bloom shapes: the
  // logo as an IFS, every copy spawning smaller copies by the shape's rule (logo-bloom.ts, BLOOM_SHAPES).
  type_OPTIONS: ['single', 'zoom', 'ring', 'edge', 'tree', 'spiral'],
  type_DEFAULT: 'zoom',

  // The four Bloom knobs every shape reads, each meaning about the same on all of them; they stay as set when the shape changes.
  bloomCopies_MIN: 1, // children per copy (arms for Spiral, branches for Tree; Ring at 3 is a Sierpinski triangle)
  bloomCopies_MAX: 8,
  bloomCopies_DEFAULT: 4,
  bloomCopies_STEP_SIZE: 1,

  bloomShrink_MIN: 0.2, // each generation's size against its parent (Spiral and Tree take a gentler step from it)
  bloomShrink_MAX: 0.8,
  bloomShrink_DEFAULT: 0.5,
  bloomShrink_STEP_SIZE: 0.01,

  bloomReach_MIN: 0.5, // how far out the children sit, in parent sizes from its middle (Edge and Tree: Reach - 1 past the edge)
  bloomReach_MAX: 2,
  bloomReach_DEFAULT: 1.05,
  bloomReach_STEP_SIZE: 0.01,

  bloomTwist_MIN: -90, // extra turn per generation, degrees (Spiral always curls about 26 a copy, so -26 straightens it)
  bloomTwist_MAX: 90,
  bloomTwist_DEFAULT: 0,
  bloomTwist_STEP_SIZE: 1,

  // A Bloom shape is reactive by default: it grows with the music's loudness, all of it only on the biggest hits and the logo alone in
  // silence. Cycle instead grows it a generation per beat to fully grown, then back in a generation per beat, and out again.
  bloomCycle_DEFAULT: false,

  // Where the logo sits on the screen, as 0..1 across the view (y down), set by the pad. The range is the limit on the
  // logo's center: 0..1 keeps the center on screen while an edge can hang off; widen it to let the logo leave entirely.
  positionX_MIN: 0,
  positionX_MAX: 1,
  positionX_DEFAULT: 0.5,
  positionX_STEP_SIZE: 0.01,
  positionY_MIN: 0,
  positionY_MAX: 1,
  positionY_DEFAULT: 0.5,
  positionY_STEP_SIZE: 0.01,

  // The point of the image the zoom dives into, as 0..1 across the image (y down), set by the pad. Picking a logo aims
  // it at the point the image itself suggests (see utils/zoomFocus), and the pad's dot moves it from there.
  focusX_MIN: 0,
  focusX_MAX: 1,
  focusX_DEFAULT: 0.5395868126430383,
  focusX_STEP_SIZE: 0.01,
  focusY_MIN: 0,
  focusY_MAX: 1,
  focusY_DEFAULT: 0.4406197810354425,
  focusY_STEP_SIZE: 0.01,
} as const
