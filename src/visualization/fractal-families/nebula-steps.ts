import { QUALITY_PROFILES } from '../../config/quality.config'

/** Ray steps per pixel on the Balanced tier: the vision bench's Light setting, where the shape stays soft cloud. */
export const NEBULA_STEPS = 28
/** No tier goes below or above these: fewer steps band, and more cost more for little that shows (Ultra's count would give 56). */
export const NEBULA_MIN_STEPS = 16
export const NEBULA_MAX_STEPS = 44
/** Steps per escape-time iteration of the tier (the fractal layer's one quality lever, the shader's uMaxIter). */
export const STEPS_PER_ITERATION = NEBULA_STEPS / QUALITY_PROFILES.balanced.fractalIterations

/** The ray steps for a tier's iteration count. */
export const clampedSteps = (iterations: number): number => Math.max(NEBULA_MIN_STEPS, Math.min(NEBULA_MAX_STEPS, Math.floor(iterations * STEPS_PER_ITERATION)))
