import type { ContoursDirection } from '../../config/configDefaults'
import { peopleConfig } from '../../config/people.config'

// How the outline effects move (docs/prd/people-effects.md, Effects and Contours), kept apart from what draws them (person-outlines.ts) so
// it can be tested with a scripted run of beats. Every length is in screen heights, measured from the people's outline.

/** The most Contours lines on screen at once. */
export const MAX_CONTOURS = 8
// The energy (AudioSnapshot.energy, the beat's too) that counts as full. Loud music sits around it.
const ENERGY_FULL = 32
// How fast a Contours line travels, in screen heights a second: it drifts in a break and is thrown out in a drop.
const CONTOUR_SPEED_QUIET = 0.05
const CONTOUR_SPEED_LOUD = 0.45
// Half a line's thickness, for the quietest and the loudest beat. On a 1080p screen that is about 3 and 48 pixels across.
const LINE_HALF_WIDTH_QUIET = 0.0015
const LINE_HALF_WIDTH_LOUD = 0.022
// A beat is detected as its hit starts, before the hit is at its loudest, so how loud it was goes on being heard for this long.
export const HIT_RISE_MS = 120
// How bright the quietest beat's line starts. The loudest starts at 1.
const LINE_ALPHA_QUIET = 0.35
// The oldest line goes over this long once the screen is full.
export const EARLY_FADE_MS = 200
// The glow between beats and on one, and how far it spreads as a share of the Reach.
const GLOW_REST = 0.7
// Past 1 the color is full for a way out from the outline before it starts to fall off, so a beat reads as a thick band of light.
const GLOW_BEAT = 1.8
const GLOW_WIDTH_REST_SHARE = 0.35
const GLOW_WIDTH_BEAT_SHARE = 0.9
// A groove's beats swell it well too, not only the loudest.
const GLOW_LOUDNESS_CURVE = 0.6

export const clamp01 = (value: number): number => Math.min(1, Math.max(0, value))

/** An energy reading as a share of full, 0 to 1. */
export const energyShare = (energy: number): number => clamp01(energy / ENERGY_FULL)

/** The Reach as set (hundredths of the screen's height, kept as stored when a preset loads) in screen heights, within the slider's range. */
export const reachHeights = (reach: number): number =>
  Math.min(peopleConfig.reach_MAX, Math.max(peopleConfig.reach_MIN, Number.isFinite(reach) ? reach : peopleConfig.reach_DEFAULT)) / 100

/** How fast a Contours line travels at this share of full energy, in screen heights a second. */
export const contourSpeed = (energy: number): number => CONTOUR_SPEED_QUIET + (CONTOUR_SPEED_LOUD - CONTOUR_SPEED_QUIET) * clamp01(energy)

/** What the outline effects hear in one frame. */
export type OutlineBeat = {
  /** A beat was detected this frame. */
  isBeat: boolean
  /** How loud it was as that beat was detected, 0 to 1. */
  loudness: number
  /** How loud it is this frame, 0 to 1, not averaged. */
  level: number
  /** How loud the music is now, 0 to 1. */
  energy: number
}

/** How loud a beat is taken to be `ageMs` after it was detected: the loudest heard since, until the hit has had time to rise (HIT_RISE_MS). */
export const heardLoudness = (loudness: number, level: number, ageMs: number): number => (ageMs <= HIT_RISE_MS ? Math.max(loudness, clamp01(level)) : loudness)

type Line = { ageMs: number; distance: number; direction: 1 | -1; loudness: number; color: number; leavingMs: number | null }

/** One line as it is drawn. */
export type DrawnLine = {
  /** Where it is from the outline: positive off the person, negative on them. */
  offset: number
  halfWidth: number
  /** 0 to 1. */
  alpha: number
  /** Which palette color it has: one more for each line sent. */
  color: number
}

/**
 * The Contours' lines. Each beat starts one at the outline that travels away from it and fades by the end of the Reach, thicker and
 * brighter for a louder beat. They travel faster as the energy rises. With no beat no line starts, and the ones already out finish their
 * trip. At most MAX_CONTOURS show: the oldest starts to go as the last place is taken, and is dropped if the next beat still finds it.
 *
 * A line moves by the time that passed times its speed, so it is at the same place after the same time at any frame rate.
 */
export class Contours {
  private lines: Line[] = []
  private sent = 0

  step = (deltaMs: number, { isBeat, loudness, level, energy }: OutlineBeat, reach: number, direction: ContoursDirection): void => {
    const travelled = contourSpeed(energy) * Math.max(0, deltaMs) / 1000
    this.lines.forEach((line) => {
      line.distance += travelled
      line.ageMs += Math.max(0, deltaMs)
      line.loudness = heardLoudness(line.loudness, level, line.ageMs)
      if (line.leavingMs !== null) line.leavingMs += deltaMs
    })
    this.lines = this.lines.filter(({ distance, leavingMs }) => distance < reach && (leavingMs === null || leavingMs < EARLY_FADE_MS))
    if (!isBeat) return
    if (this.lines.length >= MAX_CONTOURS) this.lines.shift()
    this.lines.push({ ageMs: 0, distance: 0, direction: direction === 'in' ? -1 : 1, loudness: heardLoudness(clamp01(loudness), level, 0), color: this.sent++, leavingMs: null })
    const [oldest] = this.lines
    if (this.lines.length >= MAX_CONTOURS && oldest) oldest.leavingMs ??= 0
  }

  /** The lines to draw, oldest first. */
  draw = (reach: number): DrawnLine[] =>
    this.lines.map(({ distance, direction, loudness, color, leavingMs }) => ({
      offset: distance * direction,
      halfWidth: LINE_HALF_WIDTH_QUIET + (LINE_HALF_WIDTH_LOUD - LINE_HALF_WIDTH_QUIET) * loudness,
      alpha: (LINE_ALPHA_QUIET + (1 - LINE_ALPHA_QUIET) * loudness) * clamp01(1 - distance / reach) * (leavingMs === null ? 1 : clamp01(1 - leavingMs / EARLY_FADE_MS)),
      color,
    }))

  count = (): number => this.lines.length

  clear = (): void => {
    this.lines = []
  }
}

/**
 * The Glow around the outline: how bright it is (1 is the full color, and more holds it full further out) and how far it spreads. It always shows, and swells with each beat by the
 * beat's own pulse (`value`, 1 on the beat and falling to 0) times how loud it was.
 */
export const outlineGlow = (pulse: number, loudness: number, reach: number): { intensity: number; width: number } => {
  const swell = clamp01(pulse) * clamp01(loudness) ** GLOW_LOUDNESS_CURVE
  return {
    intensity: GLOW_REST + (GLOW_BEAT - GLOW_REST) * swell,
    width: reach * (GLOW_WIDTH_REST_SHARE + (GLOW_WIDTH_BEAT_SHARE - GLOW_WIDTH_REST_SHARE) * swell),
  }
}
