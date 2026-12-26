// Is this still the same song? Features for the song change model (section-model.ts), one vector every 250 ms.
//
// The section features (section-features.ts) describe the last few seconds against the song's own top level: enough to hear the gap between
// two songs, not enough to hear one song blended or cut into another, where nothing goes quiet. This asks the question a listener asks:
// does the last 12 seconds sound like anything heard in the last three minutes?
//
// Every 4 s a snapshot of the last 12 s goes into a bank that holds three minutes of them. A snapshot is how the music sounds whatever its
// loudness: the balance of the five bands, how far each band swings between its loud and quiet moments, and the rhythm of the low bands and
// of the high bands (the autocorrelation of their rises over lags up to 4 s, which holds the tempo and the drum pattern but not where the
// beat falls). Every slot the last 12 s are compared with every snapshot that ended at least 30 s ago, far enough back that a long blend has
// not reached it. A new section of the same song usually sounds like an earlier one (the second drop like the first); a new song matches
// nothing in the bank, and keeps not matching.
//
// With the front end's pitch frames (frontend/pitch.ts, twice a second) a snapshot also holds the notes of its 12 s, folded into one octave
// at a third of a semitone: two songs at the same tempo with the same kind of drums still differ in their notes and their tuning. The
// note features are zero without pitch frames (band levels alone, a recording replayed), and the model is trained on both.
//
// Nothing here is reset when a song starts: the bank simply rolls on, so the model sees the same numbers live as in training.
import { PITCH_BINS } from '../frontend/pitch'
import { SLOT_MS, TICK_MS } from './section-features'

const BANDS = 5
const TICKS_PER_SLOT = SLOT_MS / TICK_MS
// What is compared: the last 12 s. Shorter and a drum fill looks like a new song; longer and a change takes longer to fill it.
const WINDOW_TICKS = 240
const MIN_TICKS = 120
const SNAPSHOT_SLOTS = 16
const BANK_SIZE = 45
const GUARD_SLOTS = 120
const LAGS = 80
const FLOOR_POWER = 1e-6
// A band's rises are counted from this far under its loudest tick of the window, so the noise of a silent band is not a rhythm.
const RANGE_DB = 36
const HELD_SLOTS = 64
// The number of snapshots compared against is reported up to this many: whether there is anything to compare with, not how long the music has played.
const REFS_CAP = 8
// What puts the four distances on one footing for the joint match: about what each is between two unrelated songs.
const SHAPE_SCALE_DB = 3
const SWING_SCALE_DB = 3
const RHYTHM_SCALE = 0.5
const PROFILE = BANDS * 2 + LAGS * 2
const LOW_AT = BANDS * 2
const HIGH_AT = LOW_AT + LAGS
// Where the change happened is looked for this far back, comparing the 8 s on each side of every moment.
const HISTORY_SLOTS = 240
const SEARCH_SLOTS = 180
const SIDE_SLOTS = 32
const MIN_AFTER_SLOTS = 8
// The notes: an octave of thirds of a semitone, from the pitch frames of the last 12 s (24 of them); at least 4 s of frames to count.
const NOTES = 36
const NOTE_FRAMES = 24
const MIN_NOTE_FRAMES = 8
const WINDOW_SLOTS = WINDOW_TICKS / TICKS_PER_SLOT

const FAMILIES = ['Shape', 'Swing', 'Low', 'High', 'Joint'] as const

export const CHANGE_FEATURE_NAMES: readonly string[] = [
  'chgRefs',
  ...FAMILIES.flatMap((family) => [`chg${family}Min`, `chg${family}Mean`, `chg${family}Last`]),
  'chgJointShape', 'chgJointSwing', 'chgJointLow', 'chgJointHigh',
  'chgJointHeld8', 'chgJointHeld16', 'chgShapeHeld8', 'chgLowHeld8', 'chgHighHeld8',
  'chgUsual', 'chgLevel', 'chgBeatLow', 'chgBeatHigh',
  'chgNotesMin', 'chgNotesMean', 'chgNotesLast', 'chgJointNotes', 'chgNotesHeld8', 'chgNotes',
]
export const CHANGE_FEATURE_COUNT = CHANGE_FEATURE_NAMES.length

const toDb = (power: number): number => 10 * Math.log10(Math.max(power, FLOOR_POWER))

export class SongChangeFeatures {
  // The last 12 s of ticks, in dB per band, and the last minute of slots as band balance (for finding where a change happened).
  private readonly tickDb = Array.from({ length: BANDS }, () => new Float64Array(WINDOW_TICKS))
  private tickHead = 0
  private tickCount = 0
  private ticksInSlot = 0
  private readonly slotSums = new Float64Array(BANDS)
  private readonly history = new Float64Array(HISTORY_SLOTS * BANDS)
  private historyHead = 0
  private historyCount = 0
  private slots = 0

  // The bank: each snapshot's profile, the slot it was taken on, its level and how new it sounded then.
  private readonly bank = new Float64Array(BANK_SIZE * PROFILE)
  private readonly bankSlot = new Float64Array(BANK_SIZE)
  private readonly bankLevel = new Float64Array(BANK_SIZE)
  private readonly bankNovelty = new Float64Array(BANK_SIZE)
  private bankHead = 0
  private bankCount = 0

  // The joint, shape, low and high minimums of the last 16 s.
  private readonly held = new Float64Array(HELD_SLOTS * 4)
  private heldHead = 0
  private readonly heldNotes = new Float64Array(HELD_SLOTS)

  // The last pitch frames folded into an octave, the slot each came on, and each snapshot's notes.
  private readonly noteFrames = new Float64Array(NOTE_FRAMES * NOTES)
  private readonly noteSlots = new Float64Array(NOTE_FRAMES).fill(-Infinity)
  private noteHead = 0
  private readonly currentNotes = new Float64Array(NOTES)
  private readonly bankNotes = new Float64Array(BANK_SIZE * NOTES)

  private readonly current = new Float64Array(PROFILE)
  private readonly window = new Float64Array(WINDOW_TICKS)
  private readonly sorted = new Float64Array(WINDOW_TICKS)
  private readonly lowRises = new Float64Array(WINDOW_TICKS)
  private readonly highRises = new Float64Array(WINDOW_TICKS)
  private readonly features = new Float64Array(CHANGE_FEATURE_COUNT)

  /**
   * Adds one 50 ms tick (mean power per band). Returns the feature vector when a 250 ms slot closes (the same array every time: read it
   * before the next tick), otherwise null.
   */
  tick = (power: ArrayLike<number>): Float64Array | null => {
    for (let b = 0; b < BANDS; b++) {
      const db = toDb(power[b] ?? 0)
      this.tickDb[b]![this.tickHead] = db
      this.slotSums[b]! += db
    }
    this.tickHead = (this.tickHead + 1) % WINDOW_TICKS
    this.tickCount = Math.min(this.tickCount + 1, WINDOW_TICKS)
    this.ticksInSlot++
    if (this.ticksInSlot < TICKS_PER_SLOT) return null
    this.closeSlot()
    return this.compute()
  }

  /** One pitch frame (PITCH_BINS strengths), as they come twice a second. Optional: without them the note features stay zero. */
  notes = (pitch: ArrayLike<number>): void => {
    const at = this.noteHead * NOTES
    this.noteFrames.fill(0, at, at + NOTES)
    let total = 0
    for (let b = 0; b < PITCH_BINS; b++) {
      this.noteFrames[at + (b % NOTES)]! += pitch[b]!
      total += pitch[b]!
    }
    // Scaled to sum to one, so a loud moment counts like a quiet one; a silent frame is left out.
    if (total > 0) for (let k = at; k < at + NOTES; k++) this.noteFrames[k]! /= total
    this.noteSlots[this.noteHead] = total > 0 ? this.slots : -Infinity
    this.noteHead = (this.noteHead + 1) % NOTE_FRAMES
  }

  // The notes of the last 12 s as a unit vector with its mean taken out (two compare by their dot product), or all zero and false when
  // there are under 4 s of pitch frames in it.
  private noteProfile = (out: Float64Array): boolean => {
    out.fill(0)
    let frames = 0
    for (let n = 0; n < NOTE_FRAMES; n++) {
      if (this.noteSlots[n]! <= this.slots - WINDOW_SLOTS) continue
      frames++
      for (let k = 0; k < NOTES; k++) out[k]! += this.noteFrames[n * NOTES + k]!
    }
    if (frames < MIN_NOTE_FRAMES) {
      out.fill(0)
      return false
    }
    let mean = 0
    for (let k = 0; k < NOTES; k++) {
      out[k] = Math.sqrt(out[k]! / frames)
      mean += out[k]! / NOTES
    }
    let norm = 0
    for (let k = 0; k < NOTES; k++) {
      out[k]! -= mean
      norm += out[k]! ** 2
    }
    norm = Math.sqrt(norm)
    if (norm < 1e-9) {
      out.fill(0)
      return false
    }
    for (let k = 0; k < NOTES; k++) out[k]! /= norm
    return true
  }

  /**
   * How long ago (ms) the sound changed most, looking back 45 s: where the 8 s after a moment differ most in band balance from the 8 s
   * before it. For a change that was heard late (a blend only reads as a new song once it is over), this is where the new song began.
   */
  changedAgoMs = (): number => {
    const count = this.historyCount
    const at = (back: number, b: number): number => this.history[((this.historyHead - 1 - back + HISTORY_SLOTS * 2) % HISTORY_SLOTS) * BANDS + b]!
    let best = MIN_AFTER_SLOTS
    let bestDistance = -1
    const before = new Float64Array(BANDS)
    const after = new Float64Array(BANDS)
    for (let back = MIN_AFTER_SLOTS; back <= SEARCH_SLOTS && back + SIDE_SLOTS <= count; back++) {
      const afterSlots = Math.min(SIDE_SLOTS, back)
      before.fill(0)
      after.fill(0)
      for (let b = 0; b < BANDS; b++) {
        for (let k = 0; k < afterSlots; k++) after[b]! += at(back - 1 - k, b) / afterSlots
        for (let k = 0; k < SIDE_SLOTS; k++) before[b]! += at(back + k, b) / SIDE_SLOTS
      }
      let distance = 0
      for (let b = 0; b < BANDS; b++) distance += (after[b]! - before[b]!) ** 2
      if (distance > bestDistance) {
        bestDistance = distance
        best = back
      }
    }
    return best * SLOT_MS
  }

  private closeSlot = (): void => {
    let mean = 0
    for (let b = 0; b < BANDS; b++) mean += this.slotSums[b]! / TICKS_PER_SLOT / BANDS
    for (let b = 0; b < BANDS; b++) this.history[this.historyHead * BANDS + b] = this.slotSums[b]! / TICKS_PER_SLOT - mean
    this.historyHead = (this.historyHead + 1) % HISTORY_SLOTS
    this.historyCount = Math.min(this.historyCount + 1, HISTORY_SLOTS)
    this.slotSums.fill(0)
    this.ticksInSlot = 0
    this.slots++
  }

  // The last 12 s as a profile: band balance, each band's swing, and the rhythm of the low and the high bands. Returns the level and how
  // clear each rhythm is.
  private profile = (out: Float64Array): { level: number; beatLow: number; beatHigh: number } => {
    const n = this.tickCount
    const start = (this.tickHead - n + WINDOW_TICKS) % WINDOW_TICKS
    const { window, sorted, lowRises, highRises } = this
    lowRises.fill(0)
    highRises.fill(0)
    let level = 0
    for (let b = 0; b < BANDS; b++) {
      const ring = this.tickDb[b]!
      let sum = 0
      let top = -Infinity
      for (let k = 0; k < n; k++) {
        const db = ring[(start + k) % WINDOW_TICKS]!
        window[k] = db
        sum += db
        if (db > top) top = db
      }
      const view = sorted.subarray(0, n)
      view.set(window.subarray(0, n))
      view.sort()
      out[b] = sum / n
      out[BANDS + b] = view[Math.floor((n - 1) * 0.9)]! - view[Math.floor((n - 1) * 0.2)]!
      level += sum / n / BANDS
      const floor = top - RANGE_DB
      const rises = b < 2 ? lowRises : highRises
      for (let k = 1; k < n; k++) {
        const rise = Math.max(window[k]!, floor) - Math.max(window[k - 1]!, floor)
        if (rise > 0) rises[k]! += rise
      }
    }
    for (let b = 0; b < BANDS; b++) out[b]! -= level
    const beatLow = this.rhythm(lowRises, n, out, LOW_AT)
    const beatHigh = this.rhythm(highRises, n, out, HIGH_AT)
    return { level, beatLow, beatHigh }
  }

  // The autocorrelation of a band group's rises over lags of 50 ms to 4 s, written as a unit vector with its mean taken out (so two of them
  // compare by their dot product). Returns its highest value from 200 ms on: how regular the rhythm is (0 only when there is none).
  private rhythm = (rises: Float64Array, n: number, out: Float64Array, at: number): number => {
    let mean = 0
    for (let k = 0; k < n; k++) mean += rises[k]! / n
    let power = 0
    for (let k = 0; k < n; k++) {
      rises[k]! -= mean
      power += rises[k]! ** 2
    }
    if (power < 1e-9) {
      out.fill(0, at, at + LAGS)
      return 0
    }
    let clearest = 0
    let sum = 0
    for (let lag = 1; lag <= LAGS; lag++) {
      let product = 0
      for (let k = lag; k < n; k++) product += rises[k]! * rises[k - lag]!
      const value = product / power
      out[at + lag - 1] = value
      sum += value
      if (lag >= 4 && value > clearest) clearest = value
    }
    const average = sum / LAGS
    let norm = 0
    for (let k = at; k < at + LAGS; k++) {
      out[k]! -= average
      norm += out[k]! ** 2
    }
    norm = Math.sqrt(norm)
    for (let k = at; k < at + LAGS; k++) out[k] = norm < 1e-6 ? 0 : out[k]! / norm
    return norm < 1e-6 ? 0 : Math.max(clearest, 1e-6)
  }

  private compute = (): Float64Array => {
    const f = this.features
    f.fill(0)
    const heldAt = this.heldHead * 4
    this.heldHead = (this.heldHead + 1) % HELD_SLOTS
    this.held.fill(0, heldAt, heldAt + 4)
    this.heldNotes[heldAt / 4] = 0
    if (this.tickCount < MIN_TICKS) return f

    const { current, bank } = this
    const { level, beatLow, beatHigh } = this.profile(current)
    const hasNotes = this.noteProfile(this.currentNotes)
    let notesMin = Infinity
    let notesSum = 0
    let notesLast = 0
    let notesAtJoint = 0
    // Against every snapshot that ended long enough ago: the closest, the average and the newest of them, for each kind of distance.
    const mins = [Infinity, Infinity, Infinity, Infinity, Infinity]
    const sums = [0, 0, 0, 0, 0]
    const last = [0, 0, 0, 0, 0]
    const atJoint = [0, 0, 0, 0]
    const distances = [0, 0, 0, 0, 0]
    let refs = 0
    let newest = -Infinity
    let usual = 0
    let usualCount = 0
    let refLevel = 0
    for (let r = 0; r < this.bankCount; r++) {
      if (this.bankSlot[r]! > this.slots - GUARD_SLOTS) continue
      const from = r * PROFILE
      let shape = 0
      let swing = 0
      for (let b = 0; b < BANDS; b++) {
        shape += (current[b]! - bank[from + b]!) ** 2
        swing += (current[BANDS + b]! - bank[from + BANDS + b]!) ** 2
      }
      // A rhythm is a unit vector, or all zero for a band group with no rises: two with none are alike, one with and one without are not.
      let low = 0
      let high = 0
      let lowThen = 0
      let highThen = 0
      for (let k = 0; k < LAGS; k++) {
        low += current[LOW_AT + k]! * bank[from + LOW_AT + k]!
        high += current[HIGH_AT + k]! * bank[from + HIGH_AT + k]!
        lowThen += bank[from + LOW_AT + k]! ** 2
        highThen += bank[from + HIGH_AT + k]! ** 2
      }
      distances[0] = Math.sqrt(shape / BANDS)
      distances[1] = Math.sqrt(swing / BANDS)
      distances[2] = Math.max(beatLow > 0 ? 1 : 0, lowThen) - low
      distances[3] = Math.max(beatHigh > 0 ? 1 : 0, highThen) - high
      distances[4] = distances[0] / SHAPE_SCALE_DB + distances[1] / SWING_SCALE_DB + (distances[2] + distances[3]) / RHYTHM_SCALE
      // The notes: alike when neither stretch has any, apart when only one does.
      let notes = 0
      let notesThen = 0
      for (let k = 0; k < NOTES; k++) {
        notes += this.currentNotes[k]! * this.bankNotes[r * NOTES + k]!
        notesThen += this.bankNotes[r * NOTES + k]! ** 2
      }
      const notesApart = Math.max(hasNotes ? 1 : 0, notesThen) - notes
      if (distances[4] < mins[4]!) {
        for (let d = 0; d < 4; d++) atJoint[d] = distances[d]!
        notesAtJoint = notesApart
      }
      notesMin = Math.min(notesMin, notesApart)
      notesSum += notesApart
      for (let d = 0; d < 5; d++) {
        mins[d] = Math.min(mins[d]!, distances[d]!)
        sums[d]! += distances[d]!
      }
      if (this.bankSlot[r]! > newest) {
        newest = this.bankSlot[r]!
        for (let d = 0; d < 5; d++) last[d] = distances[d]!
        notesLast = notesApart
      }
      if (this.bankNovelty[r]! >= 0) {
        usual += this.bankNovelty[r]!
        usualCount++
      }
      refLevel += this.bankLevel[r]!
      refs++
    }

    let i = 0
    f[i++] = Math.min(refs, REFS_CAP)
    if (refs > 0) {
      for (let d = 0; d < 5; d++) {
        f[i++] = mins[d]!
        f[i++] = sums[d]! / refs
        f[i++] = last[d]!
      }
      for (let d = 0; d < 4; d++) f[i++] = atJoint[d]!
      this.held[heldAt] = mins[4]!
      this.held[heldAt + 1] = mins[0]!
      this.held[heldAt + 2] = mins[2]!
      this.held[heldAt + 3] = mins[3]!
      this.heldNotes[heldAt / 4] = notesMin
      // How new the music has sounded without a break: the lowest of each minimum over the last 8 and 16 s.
      const heldMin = (column: number, slots: number): number => {
        let lowest = Infinity
        for (let k = 0; k < slots; k++) lowest = Math.min(lowest, this.held[((this.heldHead - 1 - k + HELD_SLOTS * 2) % HELD_SLOTS) * 4 + column]!)
        return lowest
      }
      f[i++] = heldMin(0, 32)
      f[i++] = heldMin(0, 64)
      f[i++] = heldMin(1, 32)
      f[i++] = heldMin(2, 32)
      f[i++] = heldMin(3, 32)
      // How new this song's own snapshots sounded when they were taken, and the level now against theirs.
      f[i++] = usualCount > 0 ? usual / usualCount : 0
      f[i++] = level - refLevel / refs
    } else {
      i += 26
    }
    f[i++] = beatLow
    f[i++] = beatHigh
    if (refs > 0) {
      f[i++] = notesMin
      f[i++] = notesSum / refs
      f[i++] = notesLast
      f[i++] = notesAtJoint
      let lowest = Infinity
      for (let k = 0; k < 32; k++) lowest = Math.min(lowest, this.heldNotes[(this.heldHead - 1 - k + HELD_SLOTS * 2) % HELD_SLOTS]!)
      f[i++] = lowest
    } else {
      i += 5
    }
    f[i++] = hasNotes ? 1 : 0

    if (this.slots % SNAPSHOT_SLOTS === 0) {
      bank.set(current, this.bankHead * PROFILE)
      this.bankNotes.set(this.currentNotes, this.bankHead * NOTES)
      this.bankSlot[this.bankHead] = this.slots
      this.bankLevel[this.bankHead] = level
      this.bankNovelty[this.bankHead] = refs > 0 ? mins[4]! : -1
      this.bankHead = (this.bankHead + 1) % BANK_SIZE
      this.bankCount = Math.min(this.bankCount + 1, BANK_SIZE)
    }
    return f
  }
}
