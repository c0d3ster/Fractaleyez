export const peopleConfig = {
  // What the people in the Video leave behind them: nothing, a streak, six copies, or the copies tinted from the palette.
  trail_OPTIONS: ['off', 'smear', 'echoes', 'color'],
  trail_DEFAULT: 'off',

  // How far back a trail reaches, in seconds. Loading keeps a preset's value as stored, so the renderer clamps it to these.
  trailLength_MIN: 0.3,
  trailLength_MAX: 2,
  trailLength_DEFAULT: 1,
  trailLength_STEP_SIZE: 0.1,

  // Whether a trail is the person's flat shape instead of their picture, and whether the other layers' regions take it for the person.
  trailSilhouette_DEFAULT: false,
  trailMask_DEFAULT: true,

  // The outline effects, each a switch of its own, so they combine.
  contours_DEFAULT: false,
  shockwave_DEFAULT: false,
  glow_DEFAULT: false,
  disperse_DEFAULT: false,

  // Which way the Contours' lines and the Shockwave travel: out from the outline, or in toward the middle of the body.
  contoursDirection_OPTIONS: ['out', 'in'],
  contoursDirection_DEFAULT: 'out',

  // How far from the outline its effects reach, in hundredths of the screen's height. The renderer clamps a stored value to these.
  reach_MIN: 5,
  reach_MAX: 50,
  reach_DEFAULT: 25,
  reach_STEP_SIZE: 1,

  // The Follow effects, which follow the head of the largest person. Each is a switch of its own.
  thirdEye_DEFAULT: false,
  tunnel_DEFAULT: false,
  lean_DEFAULT: false,
} as const
