import { isFeatureEnabled } from '../../config/featureFlags'
import { goldenType } from './golden'
import { hopalongType } from './hopalong'
import { ORBIT_KNOBS, type KnobText, type OrbitKnob, type OrbitParams, type OrbitType } from './orbit-type'

export * from './orbit-type'
export { armCount, armPlace, armsValue, FIBONACCI, GOLDEN_ANGLE, goldenDrawn, goldenType, openingOf, PHI, seedAngle, seedPull, seedShrink, wrapTurn } from './golden'
export { AGREE_SHARE, completeLayer, FIGURE_POINTS, fillGrid, FILL_GRID_MAX, hopalongType, layerSeeds, RESEED_TRIES, sharedBounds, turnCentre, type OrbitBounds } from './hopalong'

/** Every type the orbit Type picker offers, in its order. A preset stores the index, so only ever append. */
export const ORBIT_TYPES: readonly OrbitType[] = [hopalongType, goldenType]

/** The type a stored `orbit.kind` value names; anything unknown is Hopalong. */
export const getOrbitType = (index: number): OrbitType => ORBIT_TYPES[Math.round(index)] ?? hopalongType

/** Whether the orbit Type picker is released (the `orbitTypes` feature flag). A preset draws its type either way. */
export const orbitTypesEnabled = (): boolean => isFeatureEnabled('orbitTypes')

/** What a knob's slider shows for a type: the type's own text, or the default (Hopalong's) when it has none. */
export const orbitKnobText = <T extends { name: string; description?: string }>(type: OrbitType, knob: string, fallback: T): T | KnobText =>
  type.knobs[knob as OrbitKnob] ?? fallback

/**
 * The knobs after switching from one type to another. A knob that means the same in both (the same name, like Radius, Sharpness and Drift
 * between Hopalong and Golden) keeps its value; one the new type reads differently (Spread becomes Arms, Shift becomes Seeds) takes the new
 * type's default. `defaultNames` are the knobs' default names (configDefaults), for types that keep them.
 */
export const knobsAfterSwitch = (
  from: OrbitType,
  to: OrbitType,
  current: OrbitParams,
  defaultNames: Record<OrbitKnob, string>,
): OrbitParams => {
  const name = (type: OrbitType, knob: OrbitKnob): string => type.knobs[knob]?.name ?? defaultNames[knob]
  return Object.fromEntries(ORBIT_KNOBS.map((knob) => [knob, name(from, knob) === name(to, knob) ? current[knob] : to.defaults[knob]])) as OrbitParams
}
