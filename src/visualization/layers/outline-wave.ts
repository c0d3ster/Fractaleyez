import type { ContoursDirection } from '../../config/configDefaults'
import { clamp01, heardLoudness, OutlineBeat } from './outline-motion'

// How fast the ring travels, in screen heights a second, in quiet and in loud music.
const WAVE_SPEED_QUIET = 0.6
const WAVE_SPEED_LOUD = 2
// How far the ring gets, in Reaches: it is one burst, so it goes well past the lines and the glow.
export const WAVE_REACHES = 2.2
// The ring refracts as the one in Effects does (postprocessing's ShockWaveEffect as post-effects.ts sets it up: waveSize 0.15, amplitude
// 0.2 and maxRadius 2, seen from 12 units away, which makes its lengths 1.2 to a screen height). It pushes the picture further than the
// ring is wide, so the picture folds over itself inside it: that is what reads as dense glass. A wider ring or a softer push only sways it.
const EFFECT_SCALE = 1.2
const WAVE_HALF_WIDTH = 0.15 / EFFECT_SCALE / 2
const WAVE_BEND = 0.2 / EFFECT_SCALE
const EFFECT_EXTENT = 2 + 0.15
// A quiet beat's push, as a share of the loudest's.
const WAVE_BEND_QUIET_SHARE = 0.8
// The last share of its way, over which it fades out.
const WAVE_FADE_SHARE = 0.35

/** The Shockwave's ring as it is drawn. */
export type DrawnWave = {
  /** How far from the outline its middle is: positive off the person, negative on them. */
  distance: number
  /** Half the ring's width. */
  halfWidth: number
  /** How far it pushes the picture behind it, at its middle: the way it travels, so negative going in. */
  bend: number
}

/**
 * The Shockwave: on a beat a narrow ring in the people's shape leaves the outline, out or in as the switch says, and refracts the picture as it passes, and is
 * gone at WAVE_REACHES times the Reach. It pushes harder for a louder beat (heardLoudness). A beat while one is out starts it again, as the Shockwave in Effects does.
 */
export class OutlineWave {
  private distance: number | null = null
  private direction: 1 | -1 = 1
  private loudness = 0
  private ageMs = 0

  step = (deltaMs: number, { isBeat, loudness, level, energy }: OutlineBeat, reach: number, direction: ContoursDirection): void => {
    if (this.distance !== null) {
      this.ageMs += Math.max(0, deltaMs)
      this.loudness = heardLoudness(this.loudness, level, this.ageMs)
      this.distance += (WAVE_SPEED_QUIET + (WAVE_SPEED_LOUD - WAVE_SPEED_QUIET) * clamp01(energy)) * Math.max(0, deltaMs) / 1000
      if (this.distance >= reach * WAVE_REACHES) this.distance = null
    }
    if (!isBeat) return
    this.distance = 0
    this.direction = direction === 'in' ? -1 : 1
    this.ageMs = 0
    this.loudness = heardLoudness(clamp01(loudness), level, 0)
  }

  draw = (reach: number): DrawnWave | null => {
    if (this.distance === null) return null
    const loud = WAVE_BEND_QUIET_SHARE + (1 - WAVE_BEND_QUIET_SHARE) * this.loudness
    const decay = clamp01(1 - (this.distance * EFFECT_SCALE) ** 2 / EFFECT_EXTENT)
    const leaving = clamp01((1 - this.distance / (reach * WAVE_REACHES)) / WAVE_FADE_SHARE)
    // The ring starts at the outline and lies ahead of it, so its middle is half its width further out.
    return { distance: this.direction * (this.distance + WAVE_HALF_WIDTH), halfWidth: WAVE_HALF_WIDTH, bend: this.direction * WAVE_BEND * loud * decay * leaving }
  }

  clear = (): void => {
    this.distance = null
  }
}
