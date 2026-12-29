import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join } from 'node:path'
import type { Connect, Plugin } from 'vite'

// The song queue: lists of songs to label one after another, served to the lab from local folders. LAB_LISTS names a JSON file with the
// lists, in the order the lab offers them (see SongList); without it the lab has no queue.

export const SONG_QUEUE_PATH = '/song-queue'

export type SongList = {
  name: string
  /** A JSON file with the track ids in order (each one's audio is <id>.mp3). Absent: every audio file in `audio`, by name. */
  songs?: string
  /** The folder with the audio. */
  audio: string
  /** The folder each song's session is saved in, as <id>.json. */
  sessions: string
  /**
   * For the review page: a JSON object by track id, each with a `lookahead` (label-ahead.py's), a `realtime` (the live tracker run over the
   * file offline) and an `expert`, in gt.json's shape (drop, build_start, build_end, break_start, break_end, seconds).
   */
  results?: string
  /** A list to go through again: songs saved with no labels and no answer count as still to do. */
  recheck?: boolean
}

const isOptional = (value: unknown, type: 'string' | 'boolean'): boolean => value === undefined || typeof value === type

const isSongList = (value: unknown): value is SongList => {
  if (typeof value !== 'object' || value === null) return false
  const { name, songs, audio, sessions, results, recheck }: Partial<Record<keyof SongList, unknown>> = value
  return typeof name === 'string' && typeof audio === 'string' && typeof sessions === 'string'
    && isOptional(songs, 'string') && isOptional(results, 'string') && isOptional(recheck, 'boolean')
}

const readLists = (path: string | undefined): SongList[] => {
  if (!path) return []
  const lists: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (!Array.isArray(lists) || !lists.every(isSongList)) throw new Error(`${path} is not a list of song lists`)
  return lists
}

const AUDIO_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.opus': 'audio/ogg',
}

/** A list's songs: its ids, or its folder's audio files under their whole names. */
export const songIds = ({ songs, audio }: SongList): string[] => {
  if (songs === undefined) {
    if (!existsSync(audio)) return []
    return readdirSync(audio).filter((file) => extname(file).toLowerCase() in AUDIO_TYPES).sort((a, b) => a.localeCompare(b))
  }
  const ids: unknown = JSON.parse(readFileSync(songs, 'utf8'))
  // The ids name files, so only plain ones.
  if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === 'string' && /^[\w-]+$/.test(id))) {
    throw new Error(`${songs} is not a list of track ids`)
  }
  return ids
}

type SongStatus = 'new' | 'skipped' | 'labelled' | 'noDrops'

// Sessions are megabytes, so each is read again only when it has changed.
const statusCache = new Map<string, { at: number; status: SongStatus }>()

/** What a song's session says: labelled, answered as having no drops, or saved with neither (skipped). */
export const sessionStatus = (path: string): SongStatus => {
  if (!existsSync(path)) return 'new'
  const at = statSync(path).mtimeMs
  const cached = statusCache.get(path)
  if (cached?.at === at) return cached.status
  const { labels, noDrops }: { labels?: unknown[]; noDrops?: boolean } = JSON.parse(readFileSync(path, 'utf8'))
  const status = noDrops ? 'noDrops' : labels && labels.length > 0 ? 'labelled' : 'skipped'
  statusCache.set(path, { at, status })
  return status
}

/** The results for one song, by source. */
export const readResults = (path: string | undefined, id: string): { lookahead: unknown; realtime: unknown; expert: unknown } => {
  const all: Record<string, { lookahead?: unknown; realtime?: unknown; expert?: unknown } | undefined> = path ? JSON.parse(readFileSync(path, 'utf8')) : {}
  const { lookahead = null, realtime = null, expert = null } = all[id] ?? {}
  return { lookahead, realtime, expert }
}

const readBody = async (req: IncomingMessage): Promise<Buffer> => {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

const sendJson = (res: ServerResponse, status: number, body: unknown): void => {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

type SessionBody = Record<string, unknown> & { labels: unknown[] }

const isSessionBody = (value: unknown): value is SessionBody =>
  typeof value === 'object' && value !== null
  && 'format' in value && value.format === 'beatsense-lab-session'
  && 'labels' in value && Array.isArray(value.labels) && 'frames' in value && Array.isArray(value.frames)

/**
 * Writes a song's session whole or not at all, over the one there. Labels made by ear that were kept once stay: a session without them (from
 * a page opened before they were kept) takes them from the one it replaces.
 */
export const saveSession = (folder: string, id: string, text: string): void => {
  const session: unknown = JSON.parse(text)
  if (!isSessionBody(session)) throw new Error('This is not a lab session.')
  const path = join(folder, `${id}.json`)
  mkdirSync(folder, { recursive: true })
  const { earLabels }: { earLabels?: unknown } = session.earLabels === undefined && existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}
  writeFileSync(`${path}.part`, earLabels === undefined ? text : JSON.stringify({ ...session, earLabels }))
  renameSync(`${path}.part`, path)
}

export const createSongQueueHandler = (listsPath: string | undefined) => async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost')
  const lists = readLists(listsPath)
  if (req.method === 'GET' && pathname === '/lists') {
    sendJson(res, 200, lists.map(({ name }) => name))
    return
  }
  const [, kind, encodedId = ''] = pathname.split('/')
  const id = decodeURIComponent(encodedId)
  // A request that names no list is for the first one with the song.
  const listName = searchParams.get('list')
  const list = lists.find((candidate) => (listName === null ? songIds(candidate).includes(id) : candidate.name === listName))
  if (!list) {
    sendJson(res, 404, { error: 'There is no such song list.' })
    return
  }
  const ids = songIds(list)
  if (req.method === 'GET' && pathname === '/songs') {
    sendJson(res, 200, ids.map((song) => {
      const status = sessionStatus(join(list.sessions, `${song}.json`))
      return { id: song, status, done: status !== 'new' && !(list.recheck && status === 'skipped') }
    }))
    return
  }
  if (!ids.includes(id)) {
    sendJson(res, 404, { error: `${id} is not on the song list.` })
    return
  }
  const audioPath = join(list.audio, list.songs === undefined ? id : `${id}.mp3`)
  if (req.method === 'GET' && kind === 'audio' && existsSync(audioPath)) {
    res.setHeader('Content-Type', AUDIO_TYPES[extname(audioPath).toLowerCase()] ?? 'application/octet-stream')
    createReadStream(audioPath).on('error', () => res.destroy()).pipe(res)
    return
  }
  const sessionPath = join(list.sessions, `${id}.json`)
  if (req.method === 'GET' && kind === 'sessions' && existsSync(sessionPath)) {
    res.setHeader('Content-Type', 'application/json')
    createReadStream(sessionPath).on('error', () => res.destroy()).pipe(res)
    return
  }
  if (req.method === 'GET' && kind === 'results') {
    sendJson(res, 200, readResults(list.results, id))
    return
  }
  if (req.method === 'PUT' && kind === 'sessions') {
    saveSession(list.sessions, id, (await readBody(req)).toString('utf8'))
    sendJson(res, 200, { saved: true })
    return
  }
  sendJson(res, 404, { error: `No ${kind} for ${id}.` })
}

export const songQueuePlugin = (): Plugin => {
  const handler = createSongQueueHandler(process.env.LAB_LISTS)
  const use = (middlewares: Connect.Server): void => {
    middlewares.use(SONG_QUEUE_PATH, (req, res) => {
      handler(req, res).catch((err: unknown) => sendJson(res, 500, { error: String(err) }))
    })
  }
  return {
    name: 'song-queue',
    configureServer: ({ middlewares }) => use(middlewares),
    configurePreviewServer: ({ middlewares }) => use(middlewares),
  }
}
