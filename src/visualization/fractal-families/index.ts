import { isFeatureEnabled } from '../../config/featureFlags'
import { bubblesFamily } from './bubbles'
import type { FractalFamily } from './family'
import { exponentialFamily } from './exponential'
import { mcmullenFamily } from './mcmullen'
import { nebulaFamily } from './nebula'
import { cubicFamily, quarticFamily } from './multibrot'
import { quadraticFamily } from './quadratic'
import { sineFamily } from './sine'
import { tieDyeFamily } from './tie-dye'

export * from './complex'
export * from './family'
export * from './koenigs'
export { bubblesFamily } from './bubbles'
export { exponentialFamily } from './exponential'
export { mcmullenFamily } from './mcmullen'
export { nebulaFamily } from './nebula'
export { cubicFamily, quarticFamily } from './multibrot'
export { quadraticFamily } from './quadratic'
export { sineFamily } from './sine'
export { tieDyeFamily } from './tie-dye'

/** Every family the Type picker offers, in its order. A preset stores the index, so only ever append. */
export const FRACTAL_FAMILIES: readonly FractalFamily[] = [quadraticFamily, cubicFamily, quarticFamily, mcmullenFamily, exponentialFamily, sineFamily, bubblesFamily, tieDyeFamily, nebulaFamily]

/** The family a stored `fractal.family` value names; anything unknown is the classic one. */
export const getFractalFamily = (index: number): FractalFamily => FRACTAL_FAMILIES[Math.round(index)] ?? quadraticFamily

/** Whether the Type picker is released (the `fractalTypes` feature flag). A preset draws its Type either way. */
export const fractalTypesEnabled = (): boolean => isFeatureEnabled('fractalTypes')
