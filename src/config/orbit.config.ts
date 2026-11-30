export const orbitConfig = {
  // Which orbit type (ORBIT_TYPES in visualization/orbit-types), picked on the orbit Type row, not a slider.
  // The max is the last type's index; orbit-types.test.ts keeps it in step with the list.
  KIND_DEFAULT: 0,
  KIND_MIN: 0,
  KIND_MAX: 1,
  KIND_STEP_SIZE: 1,

  A_MIN: 1,
  A_MAX: 10,
  A_DEFAULT: 5,
  A_STEP_SIZE: 0.1,

  B_MIN: 0,
  B_MAX: 1,
  B_DEFAULT: 0.5,
  B_STEP_SIZE: 0.01,

  C_MIN: 0,
  C_MAX: 10,
  C_DEFAULT: 5.5,
  C_STEP_SIZE: 0.1,

  D_MIN: 0,
  D_MAX: 1,
  D_DEFAULT: 0.5,
  D_STEP_SIZE: 0.1,

  E_MIN: 0,
  E_MAX: 1,
  E_DEFAULT: 0,
  E_STEP_SIZE: 0.1,
} as const
