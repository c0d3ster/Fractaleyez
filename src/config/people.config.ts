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
} as const
