import { serializeSessionFile, type LabSessionFile } from '../recording/sessionFile'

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
