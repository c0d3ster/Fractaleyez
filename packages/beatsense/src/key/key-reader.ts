// The key of the music playing, from the notes the front end reads twice a second (frontend/pitch.ts).
//
//  1. The pitch frames are averaged over about the last 45 s (each frame scaled to sum to one, so loud moments count like quiet ones).
//  2. The average is folded into the twelve notes twice, once for the bass (under 220 Hz, where the root usually sits) and once for the
//     rest, after finding the tuning: a track a third of a semitone sharp or flat puts its notes between the bins.
//  3. A small network (key-model.json, trained on labelled dance tracks) gives the 24 keys a probability each.
//  4. The key shown only changes once another key has led for 6 s, so it does not flicker between a key and its neighbours.
import { PITCH_BINS, PITCH_BINS_PER_SEMITONE } from '../frontend/pitch'
import keyModelJson from './key-model.json'

export type KeyModelData = {
  /** hidden x 24 input weights and the hidden biases, then 24 x hidden output weights and the 24 output biases. */
  w1: number[][]
  b1: number[]
  w2: number[][]
  b2: number[]
}

export type MusicalKey = {
  /** 0 to 11, C to B. */
  tonic: number
  minor: boolean
  /** "F minor", "Ab major". */
  name: string
  /** The Camelot wheel code DJs mix by: "4A" for F minor, "8B" for C major. */
  camelot: string
  /** The network's probability for this key, 0 to 1. */
  confidence: number
}

export const KEY_MODEL: KeyModelData = keyModelJson
export const KEY_FEATURES = 24

const NOTES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const
// Bin 0 is A1; C is nine semitones under the A above it.
const A_TO_C = 9
const BASS_SEMITONES = 24
const AVERAGE_MS = 45000
const FRAME_MS = 500
const DECAY = Math.exp(-FRAME_MS / AVERAGE_MS)
// No key before 8 s of music, and a frame under a twentieth of the loudest recent one is silence.
const MIN_WEIGHT = 12
const SILENT_SHARE = 0.05
const LOUDEST_DECAY = 0.995
const SWITCH_FRAMES = 12
// What a song change leaves of the average: the key stays shown, and the new song outweighs the old within a few seconds.
const KEPT_ON_SONG_CHANGE = 0.2

/** The 24 numbers the key model reads from an averaged pitch frame: the twelve notes of the mids and highs, then of the bass, each summing to one, square-rooted. */
export const keyFeatures = (average: ArrayLike<number>, out: Float64Array = new Float64Array(KEY_FEATURES)): Float64Array => {
  const tuned = [0, 0, 0]
  for (let b = 0; b < PITCH_BINS; b++) tuned[b % PITCH_BINS_PER_SEMITONE]! += average[b]!
  // Notes on the bins (0), a third of a semitone sharp (+1) or flat (-1).
  const shift = tuned[1]! > tuned[0]! && tuned[1]! >= tuned[2]! ? 1 : tuned[2]! > tuned[0]! ? -1 : 0
  out.fill(0)
  const sums = [0, 0]
  for (let b = 0; b < PITCH_BINS; b++) {
    const semitone = Math.round((b - shift) / PITCH_BINS_PER_SEMITONE)
    const group = semitone < BASS_SEMITONES ? 1 : 0
    out[group * 12 + ((((semitone + A_TO_C) % 12) + 12) % 12)]! += average[b]!
    sums[group]! += average[b]!
  }
  for (let i = 0; i < KEY_FEATURES; i++) out[i] = sums[i < 12 ? 0 : 1]! > 0 ? Math.sqrt(out[i]! / sums[i < 12 ? 0 : 1]!) : 0
  return out
}

/** The model's probability for each of the 24 keys (major C to B, then minor C to B). */
export const keyProbabilities = (model: KeyModelData, features: ArrayLike<number>): Float64Array => {
  const hidden = model.w1.map((row, h) => Math.max(0, row.reduce((sum, w, i) => sum + w * features[i]!, model.b1[h]!)))
  const scores = model.w2.map((row, k) => row.reduce((sum, w, h) => sum + w * hidden[h]!, model.b2[k]!))
  const top = Math.max(...scores)
  const exp = scores.map((s) => Math.exp(s - top))
  const total = exp.reduce((sum, e) => sum + e, 0)
  return Float64Array.from(exp, (e) => e / total)
}

export const keyOf = (index: number, confidence: number): MusicalKey => {
  const tonic = index % 12
  const minor = index >= 12
  // The Camelot number goes up a fifth at a time; a minor key shares its number with the major three semitones up.
  const camelot = ((((minor ? tonic + 3 : tonic) * 7) % 12) + 7) % 12 + 1
  return { tonic, minor, name: `${NOTES[tonic]} ${minor ? 'minor' : 'major'}`, camelot: `${camelot}${minor ? 'A' : 'B'}`, confidence }
}

export class KeyReader {
  private readonly average = new Float64Array(PITCH_BINS)
  private weight = 0
  private loudest = 0
  private readonly features = new Float64Array(KEY_FEATURES)
  private shown: number | null = null
  private confidence = 0
  private leader: number | null = null
  private leaderFrames = 0

  constructor(private readonly model: KeyModelData = KEY_MODEL) {}

  /** One pitch frame (PITCH_BINS strengths), as they come twice a second. */
  push = (pitch: ArrayLike<number>): void => {
    let total = 0
    for (let b = 0; b < PITCH_BINS; b++) total += pitch[b]!
    this.loudest = Math.max(this.loudest * LOUDEST_DECAY, total)
    if (total <= this.loudest * SILENT_SHARE) return
    for (let b = 0; b < PITCH_BINS; b++) this.average[b] = this.average[b]! * DECAY + pitch[b]! / total
    this.weight = this.weight * DECAY + 1
    if (this.weight < MIN_WEIGHT) return

    const probabilities = keyProbabilities(this.model, keyFeatures(this.average, this.features))
    let best = 0
    for (let k = 1; k < probabilities.length; k++) if (probabilities[k]! > probabilities[best]!) best = k
    if (this.shown === null || best === this.shown) {
      this.shown = best
      this.leader = null
    } else {
      this.leaderFrames = best === this.leader ? this.leaderFrames + 1 : 1
      this.leader = best
      if (this.leaderFrames >= SWITCH_FRAMES) {
        this.shown = best
        this.leader = null
      }
    }
    this.confidence = probabilities[this.shown]!
  }

  /** The key now shown, or null before 8 s of music. */
  getKey = (): MusicalKey | null => (this.shown === null ? null : keyOf(this.shown, this.confidence))

  /** A new song: the key stays up while the new song's notes take over the average within a few seconds. */
  songChanged = (): void => {
    for (let b = 0; b < PITCH_BINS; b++) this.average[b]! *= KEPT_ON_SONG_CHANGE
    this.weight *= KEPT_ON_SONG_CHANGE
  }

  reset = (): void => {
    this.average.fill(0)
    this.weight = 0
    this.loudest = 0
    this.shown = null
    this.confidence = 0
    this.leader = null
  }
}
