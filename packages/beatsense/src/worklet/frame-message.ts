import { PITCH_BINS } from '../frontend/pitch'
import { SPECTRUM_BANDS } from '../risers'
import { ONSET_BANDS } from '../onset'
import type { AudioFrame } from '../driver'

/** The capture hop: frames a second. It matches what the models were trained at, so the analysis needs no retrain. */
export const CAPTURE_HZ = 60

/** The name the processor is registered under, which AudioSource looks it up by. */
export const PROCESSOR_NAME = 'beatsense-capture'

/** What the main thread can tell the processor. */
export type CaptureCommand = { type: 'spectrum'; on: boolean }

/** One measured frame as the worklet makes it. Its time is the frame's index over the hop rate, i.e. the sample count, never a wall clock. */
export type CaptureFrame = {
  /** 1-based: frame n ends at sample floor(n * sampleRate / CAPTURE_HZ). */
  index: number
  levels: number[]
  energy: number
  spectrum?: Uint8Array
  /** The notes (pitch.ts), on about two frames a second. */
  pitch?: Float32Array
}

const HEADER = 3
const BANDS = ONSET_BANDS.length

/**
 * A frame as one Float64Array (index, energy, what follows the levels: 1 for a spectrum, 2 for the notes, 3 for both; the levels, the
 * spectrum, the notes), so it can move between threads as a transferable buffer.
 */
export const packFrame = ({ index, levels, energy, spectrum, pitch }: CaptureFrame): Float64Array => {
  const pitchAt = HEADER + BANDS + (spectrum ? SPECTRUM_BANDS : 0)
  const out = new Float64Array(pitchAt + (pitch ? PITCH_BINS : 0))
  out[0] = index
  out[1] = energy
  out[2] = (spectrum ? 1 : 0) + (pitch ? 2 : 0)
  if (pitch) out.set(pitch, pitchAt)
  for (let b = 0; b < BANDS; b++) out[HEADER + b] = levels[b] ?? 0
  if (spectrum) for (let i = 0; i < SPECTRUM_BANDS; i++) out[HEADER + BANDS + i] = spectrum[i] ?? 0
  return out
}

export const unpackFrame = (packed: Float64Array): CaptureFrame => {
  const frame: CaptureFrame = { index: packed[0] ?? 0, energy: packed[1] ?? 0, levels: Array.from(packed.subarray(HEADER, HEADER + BANDS)) }
  const follows = packed[2] ?? 0
  const hasSpectrum = follows === 1 || follows === 3
  if (hasSpectrum) frame.spectrum = Uint8Array.from(packed.subarray(HEADER + BANDS, HEADER + BANDS + SPECTRUM_BANDS))
  const pitchAt = HEADER + BANDS + (hasSpectrum ? SPECTRUM_BANDS : 0)
  if (follows >= 2) frame.pitch = Float32Array.from(packed.subarray(pitchAt, pitchAt + PITCH_BINS))
  return frame
}

/** The driver's input for a capture frame, on the audio clock (ms from the first sample). */
export const toAudioFrame = ({ index, levels, energy, spectrum, pitch }: CaptureFrame, hz: number = CAPTURE_HZ): AudioFrame => {
  const frame: AudioFrame = { t: (index * 1000) / hz, deltaMs: 1000 / hz, levels, energy }
  if (spectrum) frame.spectrum = spectrum
  if (pitch) frame.pitch = pitch
  return frame
}
