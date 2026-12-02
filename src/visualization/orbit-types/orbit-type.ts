/** The five orbit knobs, stored as `orbit.a` to `orbit.e`. Every type reads the same five, so presets, Auto and the mobile sliders work for all. */
export type OrbitKnob = 'a' | 'b' | 'c' | 'd' | 'e'

export const ORBIT_KNOBS: readonly OrbitKnob[] = ['a', 'b', 'c', 'd', 'e']

export type OrbitParams = Record<OrbitKnob, number>

/**
 * A knob's name and description for one type, shown on its slider, and optionally its own slider step and readout (Golden's Arms snaps
 * between Fibonacci counts and reads as the count, not the stored 0 to 1).
 */
export type KnobText = { name: string; description: string; step?: number; format?: (value: number) => string }

/** Writes particle `index` of layer `layer` (the visualizer scales every point to fit afterwards). */
export type WritePoint = (layer: number, index: number, x: number, y: number) => void

/**
 * A kind of orbit the orbit layer can draw: a rule that places every particle of every layer in the plane from the five knobs. The
 * visualizer owns everything else (sprites, depth, spin, crossfades, colors), so a type is only this rule plus how its knobs read.
 */
export type OrbitType = {
  /** Stored in presets as the type's index in ORBIT_TYPES; the key is for code and tests. */
  key: string
  /** Name on the Type picker. */
  label: string
  /** Shown in the info strip, in plain words. */
  description: string
  /** What each knob does for this type. A knob left out keeps the name and description in configDefaults. */
  knobs: Partial<Record<OrbitKnob, KnobText>>
  /** The knobs picking this type sets, so it starts from its best look. Presets keep whatever knobs they saved. */
  defaults: OrbitParams
  /**
   * Whether a small knob change makes a small change to the points. A smooth type's knobs reshape it in place every frame, and Switcheroo
   * kicks it on the beat (`kick`); any other type (Hopalong reshuffles every point) changes shape behind a crossfade.
   */
  smooth?: boolean
  /** Keeps the shape's center on the origin with one scale on both axes, instead of stretching its bounds to fill the screen. */
  centered?: boolean
  /**
   * A smooth type's knobs bent by a beat kick. `amount` is signed, alternates each beat and eases back to 0; at full strength it starts at
   * ±KICK_DEPTH, scaled down at lower travel speeds (see the visualizer's kickStrength).
   */
  kick?: (params: OrbitParams, amount: number) => OrbitParams
  /**
   * How many of each layer's particles are drawn, the first ones: the rest are still placed but left out of the draw. For a type whose
   * shape needs the count to divide evenly (Golden: the same number on every arm). Omitted means all of them.
   */
  drawn?: (params: OrbitParams, particlesPerLayer: number) => number
  generate: (params: OrbitParams, layers: number, particlesPerLayer: number, write: WritePoint) => void
}
