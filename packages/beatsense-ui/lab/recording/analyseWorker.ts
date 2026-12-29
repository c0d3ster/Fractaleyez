import { analyseTrack, type TrackFile, type TrackSamples } from './analyseTrack'
import type { LabSessionFile } from './sessionFile'

// analyseTrack off the page's thread, so a song can be played and labelled while it runs.

export type AnalyseRequest = { track: TrackSamples; file: TrackFile }

export type AnalyseReply = { session: LabSessionFile } | { error: string }

self.addEventListener('message', ({ data: { track, file } }: MessageEvent<AnalyseRequest>) => {
  const reply = (message: AnalyseReply): void => self.postMessage(message)
  analyseTrack(track, file).then((session) => reply({ session })).catch((err: unknown) => reply({ error: String(err) }))
})
