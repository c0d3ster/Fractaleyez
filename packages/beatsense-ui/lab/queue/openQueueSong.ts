import { analyseInWorker } from '../recording/analyseInWorker'
import { emptyTrackSession } from '../recording/analyseTrack'
import { parseSessionFile, type LabSessionFile } from '../recording/sessionFile'
import { fetchAudio, fetchSession, fetchSongs, type SongRef } from './songQueueApi'

// What the lab's audio context usually runs at, and what a track is decoded to.
const SAMPLE_RATE = 48000

/**
 * A queue song's session: the saved one, or for a song without one, an empty one to label at once, with the live analysis of the whole
 * track to run meanwhile (`analyse`, again if it fails). So labelling can jump around the song without beatsense hearing the jumps. Its clock is song time.
 */
export const openQueueSong = async (song: SongRef): Promise<{ session: LabSessionFile; analyse: (() => Promise<LabSessionFile>) | null }> => {
  const songs = await fetchSongs(song.list)
  if (songs.some((entry) => entry.id === song.id && entry.status !== 'new')) {
    return { session: parseSessionFile(await (await fetchSession(song)).text()), analyse: null }
  }
  const audio = await fetchAudio(song)
  const decoded = await new OfflineAudioContext(1, 1, SAMPLE_RATE).decodeAudioData(await audio.arrayBuffer())
  const track = { sampleRate: decoded.sampleRate, channels: Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i)) }
  const file = { name: audio.name, size: audio.size }
  return { session: emptyTrackSession(track, file), analyse: () => analyseInWorker({ track, file }) }
}
