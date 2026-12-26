import { clamp01, OutlineBeat } from './outline-motion'

// How fast the ring travels, in screen heights a second, in quiet and in loud music.
const WAVE_SPEED_QUIET = 0.35
const WAVE_SPEED_LOUD = 1.2
// How far the wave pushes the picture at its start, for the loudest beat, and how wide its ring is as a share of the Reach.
const WAVE_BEND = 0.04
const WAVE_BEND_QUIET_SHARE = 0.5
const WAVE_WIDTH_SHARE = 0.25

/** The Shockwave's ring as it is drawn. */
export type DrawnWave = {
  /** How far from the outline its middle is. */
  distance: number
  /** Half the ring's width. */
  halfWidth: number
  /** How far it pushes the picture behind it, at its middle. */
  bend: number
}

/**
 * The Shockwave: on a beat a ring in the people's shape leaves the outline and bends the picture behind it, weaker as it goes, and is
 * gone at the end of the Reach. A beat while one is out starts it again, as the Shockwave in Effects does.
 */
export class OutlineWave {
  private distance: number | null = null
  private loudness = 0

  step = (deltaMs: number, { isBeat, loudness, energy }: OutlineBeat, reach: number): void => {
    if (this.distance !== null) {
      this.distance += (WAVE_SPEED_QUIET + (WAVE_SPEED_LOUD - WAVE_SPEED_QUIET) * clamp01(energy)) * Math.max(0, deltaMs) / 1000
      if (this.distance >= reach) this.distance = null
    }
    if (!isBeat) return
    this.distance = 0
    this.loudness = clamp01(loudness)
  }

  draw = (reach: number): DrawnWave | null => {
    if (this.distance === null) return null
    const strength = (WAVE_BEND_QUIET_SHARE + (1 - WAVE_BEND_QUIET_SHARE) * this.loudness) * clamp01(1 - this.distance / reach)
    return { distance: this.distance, halfWidth: reach * WAVE_WIDTH_SHARE, bend: WAVE_BEND * strength }
  }

  clear = (): void => {
    this.distance = null
  }
}
