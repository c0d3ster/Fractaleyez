import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Connect, Plugin } from 'vite'

// The song queue: a list of songs to label one after another, served to the lab from local folders: the song list, each song's audio, and a folder its sessions are saved in,
// one per song. Set by environment variables, and off without them:
//   LAB_SONGS     a JSON list of track ids, in the order to label them
//   LAB_AUDIO     the folder with <id>.mp3
//   LAB_SESSIONS  where <id>.json is written
//   LAB_RESULTS   optional: a JSON object by track id, each with a `lookahead` (label-ahead.py's), a `realtime` (the live tracker run
//                 over the file offline) and an `expert`, in gt.json's shape (drop, build_start, build_end, break_start, break_end, seconds), for the review page

export const SONG_QUEUE_PATH = '/song-queue'

export type SongQueueFolders = { songs: string; audio: string; sessions: string; results?: string }

const foldersFromEnv = (): SongQueueFolders | null => {
  const { LAB_SONGS: songs, LAB_AUDIO: audio, LAB_SESSIONS: sessions, LAB_RESULTS: results } = process.env
  return songs && audio && sessions ? { songs, audio, sessions, results } : null
}

const readIds = (path: string): string[] => {
  const ids: unknown = JSON.parse(readFileSync(path, 'utf8'))
  // The ids name files, so only plain ones.
  if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === 'string' && /^[\w-]+$/.test(id))) {
    throw new Error(`${path} is not a list of track ids`)
  }
  return ids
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

/** Writes a song's session whole or not at all. `keepOld` (a new pass over the song) moves the one there aside instead of replacing it. */
export const saveSession = (folder: string, id: string, body: Buffer, keepOld: boolean, now: number = Date.now()): void => {
  const path = join(folder, `${id}.json`)
  mkdirSync(folder, { recursive: true })
  writeFileSync(`${path}.part`, body)
  if (keepOld && existsSync(path)) {
    const replaced = join(folder, 'replaced')
    mkdirSync(replaced, { recursive: true })
    renameSync(path, join(replaced, `${id}-${now}.json`))
  }
  renameSync(`${path}.part`, path)
}

export const createSongQueueHandler = (folders: SongQueueFolders | null) => async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost')
  if (!folders) {
    // No queue: the lab works as it does without one.
    if (pathname === '/songs') sendJson(res, 200, [])
    else sendJson(res, 404, { error: 'There is no song queue.' })
    return
  }
  const ids = readIds(folders.songs)
  if (req.method === 'GET' && pathname === '/songs') {
    sendJson(res, 200, ids.map((song) => ({ id: song, saved: existsSync(join(folders.sessions, `${song}.json`)) })))
    return
  }
  const [, kind, id = ''] = pathname.split('/')
  if (!ids.includes(id)) {
    sendJson(res, 404, { error: `${id} is not on the song list.` })
    return
  }
  const audioPath = join(folders.audio, `${id}.mp3`)
  if (req.method === 'GET' && kind === 'audio' && existsSync(audioPath)) {
    res.setHeader('Content-Type', 'audio/mpeg')
    createReadStream(audioPath).on('error', () => res.destroy()).pipe(res)
    return
  }
  const sessionPath = join(folders.sessions, `${id}.json`)
  if (req.method === 'GET' && kind === 'sessions' && existsSync(sessionPath)) {
    res.setHeader('Content-Type', 'application/json')
    createReadStream(sessionPath).on('error', () => res.destroy()).pipe(res)
    return
  }
  if (req.method === 'GET' && kind === 'results') {
    sendJson(res, 200, readResults(folders.results, id))
    return
  }
  if (req.method === 'PUT' && kind === 'sessions') {
    const body = await readBody(req)
    JSON.parse(body.toString('utf8'))
    saveSession(folders.sessions, id, body, searchParams.has('new'))
    sendJson(res, 200, { saved: true })
    return
  }
  sendJson(res, 404, { error: `No ${kind} for ${id}.` })
}

export const songQueuePlugin = (): Plugin => {
  const handler = createSongQueueHandler(foldersFromEnv())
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
