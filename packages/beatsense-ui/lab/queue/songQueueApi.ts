import type { SongSection } from 'beatsense'

import { serializeSessionFile, type LabSessionFile } from '../recording/sessionFile'
import type { SongMarks } from '../recording/songMarks'
import type { SectionRun } from '../recording/timeline'

// The page's side of songQueuePlugin.

const API = '/song-queue'

/** A song on one of the lists. */
export type SongRef = { list: string; id: string }

const STATUSES = ['new', 'skipped', 'labelled', 'noDrops'] as const

/** Not saved yet, saved with no labels, labelled, or answered as having no drops. */
export type SongStatus = (typeof STATUSES)[number]

export type QueueSong = { id: string; status: SongStatus; done: boolean }

const isSong = (value: unknown): value is QueueSong =>
  typeof value === 'object' && value !== null
  && 'id' in value && typeof value.id === 'string'
  && 'status' in value && STATUSES.some((status) => status === value.status)
  && 'done' in value && typeof value.done === 'boolean'

const request = async (path: string, init?: RequestInit): Promise<Response> => {
  const response = await fetch(`${API}${path}`, init)
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`)
  return response
}

const pathTo = (kind: string, { list, id }: SongRef): string => `/${kind}/${encodeURIComponent(id)}?list=${encodeURIComponent(list)}`

/** The lists' names; none when the lab was started without any. */
export const fetchLists = async (): Promise<string[]> => {
  const lists: unknown = await (await request('/lists')).json()
  if (!Array.isArray(lists) || !lists.every((name): name is string => typeof name === 'string')) throw new Error('The song lists are not valid.')
  return lists
}

export const fetchSongs = async (list: string): Promise<QueueSong[]> => {
  const songs: unknown = await (await request(`/songs?list=${encodeURIComponent(list)}`)).json()
  if (!Array.isArray(songs) || !songs.every(isSong)) throw new Error('The song list is not valid.')
  return songs
}

export const fetchAudio = async (song: SongRef): Promise<File> => {
  const blob = await (await request(pathTo('audio', song))).blob()
  return new File([blob], /\.[a-z0-9]{2,5}$/i.test(song.id) ? song.id : `${song.id}.mp3`, { type: blob.type })
}

export const fetchSession = async (song: SongRef): Promise<File> => new File([await (await request(pathTo('sessions', song))).blob()], `${song.id}.json`)

/** The session as it is saved: a drop label takes back an answer that there are none. */
export const settled = ({ noDrops, ...session }: LabSessionFile): LabSessionFile =>
  (noDrops && !session.labels.some(({ kind }) => kind === 'drop') ? { ...session, noDrops } : session)

export const statusOf = ({ labels, noDrops }: LabSessionFile): SongStatus => (noDrops ? 'noDrops' : labels.length > 0 ? 'labelled' : 'skipped')

/** Saves a song's session over the one before. */
export const putSession = async (song: SongRef, file: LabSessionFile): Promise<void> => {
  await request(pathTo('sessions', song), { method: 'PUT', body: serializeSessionFile(settled(file)) })
}

/** The next song still to do after `from`, wrapping round; -1 when every other one is done. */
export const nextToDo = (songs: readonly QueueSong[], from: number): number => {
  const later = songs.findIndex(({ done }, i) => i > from && !done)
  return later >= 0 ? later : songs.findIndex(({ done }, i) => i !== from && !done)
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

export const fetchResults = async (song: SongRef): Promise<SongResults> => {
  const data: unknown = await (await request(pathTo('results', song))).json()
  if (typeof data !== 'object' || data === null || !('lookahead' in data && 'realtime' in data && 'expert' in data)) throw new Error('The results file is not valid.')
  return { lookahead: parseMarks(data.lookahead), realtime: parseMarks(data.realtime), expert: parseMarks(data.expert) }
}
