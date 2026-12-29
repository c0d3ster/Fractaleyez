import { AnalysisHost, buildSectionLog, FrameEmitter } from 'beatsense'

import { SESSION_FORMAT, SESSION_VERSION, type LabSessionFile, type SessionPlayback } from './sessionFile'
import { SessionRecorder } from './sessionRecorder'

// The live analysis of a whole track without playing it: the capture worklet's measuring and the analysers, fed the samples in order as
// fast as they go. Every analyser runs on the sample clock and hears only what came before, so this is what they call live in Direct mode.

/** The capture worklet's block, in samples. */
const BLOCK = 128

/** A decoded track: its samples, a list per channel. */
export type TrackSamples = { sampleRate: number; channels: readonly Float32Array[] }

export type TrackFile = { name: string; size: number }

export const trackDurationMs = ({ sampleRate, channels }: TrackSamples): number => ((channels[0]?.length ?? 0) / sampleRate) * 1000

/** The playback of a track from start to end, so its session's clock is song time. */
const wholePlayback = (file: TrackFile, durationMs: number): SessionPlayback => ({
  file: { ...file, durationMs },
  mode: 'direct',
  segments: [{ atMs: 0, songMs: 0, loop: null }, { atMs: durationMs, songMs: null, loop: null }],
})

/** The session of a track not analysed yet: something to label while analyseTrack runs, on the same clock. */
export const emptyTrackSession = (track: TrackSamples, file: TrackFile): LabSessionFile => {
  const now = new Date()
  const endMs = trackDurationMs(track)
  return {
    format: SESSION_FORMAT, version: SESSION_VERSION, recordedAt: now.toISOString(), sampleRate: track.sampleRate, startMs: 0, endMs,
    frames: [], drumHits: [], labels: [], sectionLog: buildSectionLog([], now), playback: wholePlayback(file, endMs),
  }
}

/** A session of `track` played once from start to end, with no labels yet. Takes a while: run it in a worker (analyseWorker.ts). */
export const analyseTrack = async (track: TrackSamples, file: TrackFile): Promise<LabSessionFile> => {
  const { sampleRate, channels } = track
  const length = channels[0]?.length ?? 0
  const emitter = new FrameEmitter(sampleRate)
  const host = new AnalysisHost()
  await host.analysers.sectionModelReady
  const recorder = new SessionRecorder()
  recorder.start(0)
  const block = new Float32Array(BLOCK)
  for (let at = 0; at < length; at += BLOCK) {
    // The mean of the channels, as the worklet mixes them; past the end, silence.
    block.fill(0)
    for (const channel of channels) {
      for (let i = 0; i < BLOCK; i++) block[i] = block[i]! + (channel[at + i] ?? 0) / channels.length
    }
    emitter.push(block).forEach((frame) => {
      const reading = host.push(frame)
      recorder.addFrame(reading, host.analysers.drumHits.getLastHits())
    })
  }
  const durationMs = trackDurationMs(track)
  recorder.stop(durationMs)
  const session = recorder.toFile({
    sectionTicks: host.analysers.sectionTracker.getRecording(),
    sampleRate,
    playback: wholePlayback(file, durationMs),
  })
  if (!session) throw new Error('The track could not be analysed.')
  return session
}
