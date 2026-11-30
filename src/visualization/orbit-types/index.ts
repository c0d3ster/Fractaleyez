import { isFeatureEnabled } from '../../config/featureFlags'
import { goldenType } from './golden'
import { hopalongType } from './hopalong'
import type { KnobText, OrbitKnob, OrbitType } from './orbit-type'

export * from './orbit-type'
export { armCount, armPlace, armsValue, FIBONACCI, GOLDEN_ANGLE, goldenType, openingOf, PHI, seedAngle, seedPull, seedShrink, wrapTurn } from './golden'
export { hopalongType } from './hopalong'

/** Every type the orbit Type picker offers, in its order. A preset stores the index, so only ever append. */
export const ORBIT_TYPES: readonly OrbitType[] = [hopalongType, goldenType]

/** The type a stored `orbit.kind` value names; anything unknown is Hopalong. */
export const getOrbitType = (index: number): OrbitType => ORBIT_TYPES[Math.round(index)] ?? hopalongType

/** Whether the orbit types beyond Hopalong are released (the `orbitTypes` feature flag). */
export const orbitTypesEnabled = (): boolean => isFeatureEnabled('orbitTypes')

/** The type drawn for a stored `orbit.kind` value: Hopalong while the other types are not released, whatever a preset says. */
export const activeOrbitType = (index: number): OrbitType => (orbitTypesEnabled() ? getOrbitType(index) : hopalongType)

/** What a knob's slider shows for a type: the type's own text, or the default (Hopalong's) when it has none. */
export const orbitKnobText = <T extends { name: string; description?: string }>(type: OrbitType, knob: string, fallback: T): T | KnobText =>
  type.knobs[knob as OrbitKnob] ?? fallback
