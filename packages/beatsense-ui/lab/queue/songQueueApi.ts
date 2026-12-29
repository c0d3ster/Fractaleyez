import type { SongSection } from 'beatsense'

import { serializeSessionFile, type LabSessionFile } from '../recording/sessionFile'
import type { SongMarks } from '../recording/songMarks'
import type { SectionRun } from '../recording/timeline'

// The page's side of songQueuePlugin.

const API = '/song-queue'

export type QueueSong = { id: string; saved: boolean }

const isSong = (value: unknown): value is QueueSong =>
  typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string' && 'saved' in value && typeof value.saved === 'boolean'

const request = async (path: string, init?: RequestInit): Promise<Response> => {
  const response = await fetch(`${API}${path}`, init)
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`)
  return response
}

export const fetchSongs = async (): Promise<QueueSong[]> => {
  const songs: unknown = await (await request('/songs')).json()
  if (!Array.isArray(songs) || !songs.every(isSong)) throw new Error('The song list is not valid.')
  return songs
}

export const fetchAudio = async (id: string): Promise<File> =>
  new File([await (await request(`/audio/${id}`)).blob()], `${id}.mp3`, { type: 'audio/mpeg' })

export const fetchSession = async (id: string): Promise<File> => new File([await (await request(`/sessions/${id}`)).blob()], `${id}.json`)

/** Saves a song's session; `newPass` keeps the file of an earlier pass aside. */
export const putSession = async (id: string, file: LabSessionFile, newPass: boolean): Promise<void> => {
  await request(`/sessions/${id}${newPass ? '?new' : ''}`, { method: 'PUT', body: serializeSessionFile(file) })
}

/** The next song without a session after `from`, wrapping round; -1 when every song has one. */
export const nextUnsaved = (songs: readonly QueueSong[], from: number): number => {
  const later = songs.findIndex(({ saved }, i) => i > from && !saved)
  return later >= 0 ? later : songs.findIndex(({ saved }, i) => i !== from && !saved)
}

const isSeconds = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === 'number')

const spans = (starts: unknown, ends: unknown, section: SongSection): SectionRun[] => {
  if (!isSeconds(starts) || !isSeconds(ends) || starts.length !== ends.length) throw new Error('The results file is not valid.')
  return starts.map((start, i) => ({ section, startMs: start * 1000, endMs: ends[i]! * 1000 }))
}

/** One source's result (label-ahead.py's or the experts', in seconds) as marks on song time. */
export const parseMarks = (data: unknown): SongMarks | null => {
  if (data === null) return null
  if (typeof data !== 'object' || !('drop' in data && 'build_start' in data && 'build_end' in data && 'break_start' in data && 'break_end' in data) || !isSeconds(data.drop)) {
    throw new Error('The results file is not valid.')
  }
  return {
    runs: [...spans(data.build_start, data.build_end, 'buildup'), ...spans(data.break_start, data.break_end, 'break')],
    dropMs: data.drop.map((seconds) => seconds * 1000),
  }
}

export type SongResults = { lookahead: SongMarks | null; realtime: SongMarks | null; expert: SongMarks | null }

export const fetchResults = async (id: string): Promise<SongResults> => {
  const data: unknown = await (await request(`/results/${id}`)).json()
  if (typeof data !== 'object' || data === null || !('lookahead' in data && 'realtime' in data && 'expert' in data)) throw new Error('The results file is not valid.')
  return { lookahead: parseMarks(data.lookahead), realtime: parseMarks(data.realtime), expert: parseMarks(data.expert) }
}
