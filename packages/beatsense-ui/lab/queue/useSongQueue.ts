import { useCallback, useEffect, useState } from 'react'

import type { LabPhase, LabSession } from '../labSession'
import { fetchAudio, fetchLists, fetchSongs, nextToDo, type QueueSong, type SongStatus } from './songQueueApi'

// The list picked last, for the next visit.
const LIST_KEY = 'beatsense-lab-song-list'

export type SongQueue = {
  /** The lists' names. */
  lists: readonly string[]
  list: string | undefined
  pickList: (list: string) => void
  songs: readonly QueueSong[]
  index: number
  id: string | undefined
  error: string | null
  /** Loads a song into the player. */
  pick: (index: number) => void
  markSaved: (id: string, status: SongStatus) => void
}

export const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** The lab's lists of songs to label (see songQueuePlugin): none when the lab was started without. `active` is off while the lab is used without them. */
export const useSongQueue = (session: LabSession, phase: LabPhase, active: boolean): SongQueue => {
  const [lists, setLists] = useState<readonly string[]>([])
  const [list, setList] = useState<string | undefined>(undefined)
  const [songs, setSongs] = useState<readonly QueueSong[]>([])
  const [index, setIndex] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const id = songs[index]?.id

  useEffect(() => {
    fetchLists().then((names) => {
      const last = window.localStorage.getItem(LIST_KEY)
      setLists(names)
      setList(names.find((name) => name === last) ?? names[0])
    }).catch((err: unknown) => setError(messageOf(err)))
  }, [])

  useEffect(() => {
    if (list === undefined) return undefined
    let current = true
    fetchSongs(list).then((next) => {
      if (!current) return
      setSongs(next)
      setIndex(Math.max(0, nextToDo(next, -1)))
      setError(null)
    }).catch((err: unknown) => {
      if (current) setError(messageOf(err))
    })
    return (): void => {
      current = false
    }
  }, [list])

  const pickList = useCallback((name: string): void => {
    window.localStorage.setItem(LIST_KEY, name)
    // Not the old list's songs under the new one's name while it loads.
    setSongs([])
    setIndex(0)
    setList(name)
  }, [])

  useEffect(() => {
    const player = phase === 'running' && active ? session.getPlayer() : null
    if (!player || list === undefined || id === undefined) return undefined
    let current = true
    player.pause()
    player.setMode('direct')
    fetchAudio({ list, id })
      .then((file) => (current ? player.load(file) : undefined))
      .catch((err: unknown) => setError(messageOf(err)))
    return (): void => {
      current = false
    }
  }, [session, phase, list, id, active])

  const markSaved = useCallback((savedId: string, status: SongStatus): void => {
    setSongs((all) => all.map((song) => (song.id === savedId ? { ...song, status, done: true } : song)))
  }, [])

  return { lists, list, pickList, songs, index, id, error, pick: setIndex, markSaved }
}
