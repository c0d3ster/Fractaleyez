import type { EffectSwitchKey } from '../../config/effects'

/** What each effect does: on hover in the config, and in the tour's bubble on a phone, where the effects are only icons. */
export const DESCRIPTIONS: Readonly<Record<EffectSwitchKey, string>> = {
  kaleidoscope: 'Mirrors the picture around the center. Drag the dial to choose how many mirrors.',
  cyclone: 'Particle layers spin in alternating directions.',
  wobWob: 'On each beat, particles are pushed back, so the scene surges toward and away from you.',
  switcheroo: 'On each beat, every other layer reshapes itself.',
  colorShift: 'On each beat, the colors are re-rolled.',
  glow: 'Bloom swells with the energy of each beat.',
  shockwave: 'A ring bursts out from the center on a loud beat.',
  rgbShift: 'Each beat throws red, green and blue copies of the picture out from it, further the harder the hit. Between beats the picture is untouched.',
}
