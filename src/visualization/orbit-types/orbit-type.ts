/** The five orbit knobs, stored as `orbit.a` to `orbit.e`. Every type reads the same five, so presets, Auto and the mobile sliders work for all. */
export type OrbitKnob = 'a' | 'b' | 'c' | 'd' | 'e'

export const ORBIT_KNOBS: readonly OrbitKnob[] = ['a', 'b', 'c', 'd', 'e']

export type OrbitParams = Record<OrbitKnob, number>

/** A knob's name and description for one type, shown on its slider. */
export type KnobText = { name: string; description: string }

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
  /**
   * Whether a small knob change makes a small change to the points. A smooth type's knobs (and the audio) reshape it in place, every frame
   * if need be; any other type (Hopalong reshuffles every point) changes shape behind a crossfade.
   */
  smooth?: boolean
  /**
   * For a self-similar type: the turn (radians) per unit of log scale that lays a scaled copy over the original. The visualizer turns each
   * depth copy by it times the log of how big that copy draws, so every copy lines up and the dive reads as one shape.
   */
  depthTwist?: (params: OrbitParams) => number
  generate: (params: OrbitParams, layers: number, particlesPerLayer: number, write: WritePoint) => void
}
