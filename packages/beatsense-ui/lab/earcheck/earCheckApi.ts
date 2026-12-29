import { serializeSessionFile, type LabSessionFile } from '../recording/sessionFile'

// The page's side of earCheckPlugin.

const API = '/earcheck-api'

export type EarCheckSong = { id: string; saved: boolean }

const isSong = (value: unknown): value is EarCheckSong =>
  typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string' && 'saved' in value && typeof value.saved === 'boolean'

const request = async (path: string, init?: RequestInit): Promise<Response> => {
  const response = await fetch(`${API}${path}`, init)
  if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`)
  return response
}

export const fetchSongs = async (): Promise<EarCheckSong[]> => {
  const songs: unknown = await (await request('/songs')).json()
  if (!Array.isArray(songs) || !songs.every(isSong)) throw new Error('The song list is not valid.')
  return songs
}

export const fetchAudio = async (id: string): Promise<File> =>
  new File([await (await request(`/audio/${id}`)).blob()], `${id}.mp3`, { type: 'audio/mpeg' })

/** Saves a song's session; `newPass` keeps the file of an earlier pass aside. */
export const putSession = async (id: string, file: LabSessionFile, newPass: boolean): Promise<void> => {
  await request(`/sessions/${id}${newPass ? '?new' : ''}`, { method: 'PUT', body: serializeSessionFile(file) })
}
