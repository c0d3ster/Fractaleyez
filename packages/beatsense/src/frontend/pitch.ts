/* eslint-disable no-bitwise */
import { Biquad, webAudioBiquad } from './biquad'

/** A third of a semitone a bin, from A1 (55 Hz) up 64 semitones to about 2.2 kHz. Bin 3n is the note n semitones over A1 at concert pitch. */
export const PITCH_BINS = 193
export const PITCH_BINS_PER_SEMITONE = 3
/** A new pitch frame this often. Notes change slowly next to beats, and one costs an 8192-point FFT. */
export const PITCH_HOP_MS = 500

const BASE_HZ = 55
const LOW_HZ = 53
const HIGH_HZ = 2250
const FFT_SIZE = 8192
// The audio is brought down to about this rate first, where 8192 samples are 0.74 s and a bin is 1.35 Hz: fine enough to tell two notes
// a semitone apart down to about 80 Hz (the frame FFT's 512 points at 44.1 kHz give 86 Hz bins, which cannot below 1.5 kHz).
const TARGET_RATE = 11025
const ANTI_ALIAS_HZ = 2600
// A note stands out of the spectrum around it: each bin counts by how far it is over the average of the 61 around it (about 80 Hz),
// which takes out drums and noise.
const FLOOR_BINS = 61

/**
 * The notes in the audio, for reading the key: PCM in, and twice a second the strength of each third of a semitone from 55 Hz to
 * 2.2 kHz. Pure TypeScript like the rest of the front end, so the same maths runs in the worklet and in Node.
 */
export class PitchAnalyser {
  private readonly step: number
  private readonly hop: number
  private readonly lowpass: [Biquad, Biquad]
  private readonly ring = new Float64Array(FFT_SIZE)
  private head = 0
  private phase = 0
  private sinceRead = 0
  private filled = 0
  private readonly window: Float64Array
  private readonly cos: Float64Array
  private readonly sin: Float64Array
  private readonly re = new Float64Array(FFT_SIZE)
  private readonly im = new Float64Array(FFT_SIZE)
  // The FFT bins from 53 Hz to 2.25 kHz, and the pitch bin each falls in.
  private readonly firstBin: number
  private readonly binOf: Int32Array
  private readonly magnitude: Float64Array
  private readonly sums: Float64Array

  constructor(sampleRate: number) {
    this.step = Math.max(1, Math.round(sampleRate / TARGET_RATE))
    const rate = sampleRate / this.step
    this.hop = Math.round((rate * PITCH_HOP_MS) / 1000)
    this.lowpass = [new Biquad(webAudioBiquad('lowpass', ANTI_ALIAS_HZ, sampleRate)), new Biquad(webAudioBiquad('lowpass', ANTI_ALIAS_HZ, sampleRate))]
    this.window = Float64Array.from({ length: FFT_SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_SIZE))
    this.cos = Float64Array.from({ length: FFT_SIZE / 2 }, (_, k) => Math.cos((-2 * Math.PI * k) / FFT_SIZE))
    this.sin = Float64Array.from({ length: FFT_SIZE / 2 }, (_, k) => Math.sin((-2 * Math.PI * k) / FFT_SIZE))
    this.firstBin = Math.ceil((LOW_HZ * FFT_SIZE) / rate)
    const lastBin = Math.floor((HIGH_HZ * FFT_SIZE) / rate)
    this.binOf = Int32Array.from({ length: lastBin - this.firstBin + 1 }, (_, i) =>
      Math.round(12 * PITCH_BINS_PER_SEMITONE * Math.log2(((this.firstBin + i) * rate) / FFT_SIZE / BASE_HZ)))
    this.magnitude = new Float64Array(this.binOf.length)
    this.sums = new Float64Array(this.binOf.length + 1)
  }

  push = (samples: ArrayLike<number>): void => {
    for (let i = 0; i < samples.length; i++) {
      const y = this.lowpass[1].process(this.lowpass[0].process(samples[i]!))
      if (++this.phase < this.step) continue
      this.phase = 0
      this.ring[this.head] = y
      this.head = (this.head + 1) % FFT_SIZE
      this.sinceRead++
      if (this.filled < FFT_SIZE) this.filled++
    }
  }

  /** A new pitch frame when half a second of audio has come in since the last one (and the first 0.74 s are in), otherwise null. */
  read = (): Float32Array | null => {
    if (this.sinceRead < this.hop || this.filled < FFT_SIZE) return null
    this.sinceRead = 0
    const { re, im, magnitude, sums, binOf } = this
    for (let i = 0; i < FFT_SIZE; i++) {
      re[i] = this.ring[(this.head + i) % FFT_SIZE]! * this.window[i]!
      im[i] = 0
    }
    this.transform()
    const n = magnitude.length
    for (let i = 0; i < n; i++) {
      magnitude[i] = Math.hypot(re[this.firstBin + i]!, im[this.firstBin + i]!)
      sums[i + 1] = sums[i]! + magnitude[i]!
    }
    const out = new Float32Array(PITCH_BINS)
    const half = (FLOOR_BINS - 1) / 2
    for (let i = 0; i < n; i++) {
      // The average of the 61 bins around this one, the edge bin standing in for those past the edge.
      const from = i - half
      const to = i + half
      let sum = sums[Math.min(n - 1, to) + 1]! - sums[Math.max(0, from)]!
      if (from < 0) sum += -from * magnitude[0]!
      if (to > n - 1) sum += (to - n + 1) * magnitude[n - 1]!
      const over = magnitude[i]! - sum / FLOOR_BINS
      const bin = binOf[i]!
      if (over > 0 && bin >= 0 && bin < PITCH_BINS) out[bin]! += over
    }
    return out
  }

  // In-place radix-2 FFT on re and im, with the twiddles from a table (fft.ts computes them as it goes, which is too slow at this size
  // for the audio thread).
  private transform = (): void => {
    const { re, im, cos, sin } = this
    const n = FFT_SIZE
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1
      for (; j & bit; bit >>= 1) j ^= bit
      j ^= bit
      if (i < j) {
        const tr = re[i]!
        re[i] = re[j]!
        re[j] = tr
        const ti = im[i]!
        im[i] = im[j]!
        im[j] = ti
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1
      const stride = n / size
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const wr = cos[k * stride]!
          const wi = sin[k * stride]!
          const a = start + k
          const b = a + half
          const xr = re[b]! * wr - im[b]! * wi
          const xi = re[b]! * wi + im[b]! * wr
          re[b] = re[a]! - xr
          im[b] = im[a]! - xi
          re[a]! += xr
          im[a]! += xi
        }
      }
    }
  }
}
