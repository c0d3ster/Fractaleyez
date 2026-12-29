import { useCallback, useEffect, useState } from 'react'

import type { LabPhase, LabSession } from '../labSession'
import type { LabSessionFile } from '../recording/sessionFile'
import { fetchAudio, fetchSongs, nextUnsaved, putSession, type QueueSong } from './songQueueApi'

export type SongQueue = {
  songs: readonly QueueSong[]
  index: number
  error: string | null
  /** Loads a song into the player. */
  pick: (index: number) => void
  /** Saves a stopped session under its song's id. */
  save: (file: LabSessionFile) => Promise<void>
  /** The review page: on the song shown, once it has a session. */
  reviewHref: string
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The lab's list of songs to label (see songQueuePlugin): empty when the lab was started without one. */
export const useSongQueue = (session: LabSession, phase: LabPhase): SongQueue => {
  const [songs, setSongs] = useState<readonly QueueSong[]>([])
  const [index, setIndex] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const id = songs[index]?.id

  useEffect(() => {
    fetchSongs().then((list) => {
      setSongs(list)
      setIndex(Math.max(0, nextUnsaved(list, -1)))
    }).catch((err: unknown) => setError(messageOf(err)))
  }, [])

  useEffect(() => {
    const player = phase === 'running' ? session.getPlayer() : null
    if (!player || id === undefined) return undefined
    let current = true
    player.pause()
    player.setMode('direct')
    fetchAudio(id)
      .then((file) => (current ? player.load(file) : undefined))
      .catch((err: unknown) => setError(messageOf(err)))
    return (): void => {
      current = false
    }
  }, [session, phase, id])

  const save = useCallback(async (file: LabSessionFile): Promise<void> => {
    // By the track that played, not the one picked now.
    const played = songs.find((song) => `${song.id}.mp3` === file.playback?.file.name)
    if (!played) return
    try {
      await putSession(played.id, file, true)
      session.markExported()
      setError(null)
      setSongs((list) => list.map((song) => (song.id === played.id ? { ...song, saved: true } : song)))
    } catch (err) {
      setError(`${played.id} was not saved (Export keeps a copy): ${messageOf(err)}`)
      throw err
    }
  }, [songs, session])

  return { songs, index, error, pick: setIndex, save, reviewHref: songs[index]?.saved ? `./review.html?song=${songs[index].id}` : './review.html' }
}
