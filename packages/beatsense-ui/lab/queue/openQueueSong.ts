import { analyseInWorker } from '../recording/analyseInWorker'
import { emptyTrackSession } from '../recording/analyseTrack'
import { parseSessionFile, type LabSessionFile } from '../recording/sessionFile'
import { fetchAudio, fetchSession, fetchSongs } from './songQueueApi'

// What the lab's audio context usually runs at, and what a track is decoded to.
const SAMPLE_RATE = 48000

/**
 * A queue song's session: the saved one, or for a song without one, an empty one to label at once, with the live analysis of the whole
 * track running meanwhile (`analysis`). So labelling can jump around the song without beatsense hearing the jumps. Its clock is song time.
 */
export const openQueueSong = async (id: string): Promise<{ session: LabSessionFile; analysis: Promise<LabSessionFile> | null }> => {
  const songs = await fetchSongs()
  if (songs.some((entry) => entry.id === id && entry.saved)) {
    return { session: parseSessionFile(await (await fetchSession(id)).text()), analysis: null }
  }
  const audio = await fetchAudio(id)
  const decoded = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(await audio.arrayBuffer())
  const track = { sampleRate: decoded.sampleRate, channels: Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i)) }
  const file = { name: audio.name, size: audio.size }
  return { session: emptyTrackSession(track, file), analysis: analyseInWorker({ track, file }) }
}
