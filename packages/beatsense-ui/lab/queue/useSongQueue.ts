import { useCallback, useEffect, useState } from 'react'

import type { LabPhase, LabSession } from '../labSession'
import { fetchAudio, fetchSongs, nextUnsaved, type QueueSong } from './songQueueApi'

export type SongQueue = {
  songs: readonly QueueSong[]
  index: number
  id: string | undefined
  error: string | null
  /** Loads a song into the player. */
  pick: (index: number) => void
  markSaved: (id: string) => void
}

export const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The lab's list of songs to label (see songQueuePlugin): empty when the lab was started without one. `active` is off while the lab is used without it. */
export const useSongQueue = (session: LabSession, phase: LabPhase, active: boolean): SongQueue => {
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
    const player = phase === 'running' && active ? session.getPlayer() : null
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
  }, [session, phase, id, active])

  const markSaved = useCallback((savedId: string): void => {
    setSongs((list) => list.map((song) => (song.id === savedId ? { ...song, saved: true } : song)))
  }, [])

  return { songs, index, id, error, pick: setIndex, markSaved }
}
