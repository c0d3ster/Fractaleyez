import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Connect, Plugin } from 'vite'

// The ear check's files, served to its page from local folders: the song list, each song's audio, and a folder its sessions are saved in,
// one per song. Set by environment variables, and off without them:
//   EAR_CHECK_SONGS     a JSON list of track ids, in the order to label them
//   EAR_CHECK_AUDIO     the folder with <id>.mp3
//   EAR_CHECK_SESSIONS  where <id>.json is written

export const EAR_CHECK_PATH = '/earcheck-api'

export type EarCheckFolders = { songs: string; audio: string; sessions: string }

const foldersFromEnv = (): EarCheckFolders | null => {
  const { EAR_CHECK_SONGS: songs, EAR_CHECK_AUDIO: audio, EAR_CHECK_SESSIONS: sessions } = process.env
  return songs && audio && sessions ? { songs, audio, sessions } : null
}

const readIds = (path: string): string[] => {
  const ids: unknown = JSON.parse(readFileSync(path, 'utf8'))
  // The ids name files, so only plain ones.
  if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === 'string' && /^[\w-]+$/.test(id))) {
    throw new Error(`${path} is not a list of track ids`)
  }
  return ids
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

export const createEarCheckHandler = (folders: EarCheckFolders | null) => async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
  if (!folders) {
    sendJson(res, 404, { error: 'Set EAR_CHECK_SONGS, EAR_CHECK_AUDIO and EAR_CHECK_SESSIONS before starting the lab.' })
    return
  }
  const ids = readIds(folders.songs)
  const { pathname, searchParams } = new URL(req.url ?? '/', 'http://localhost')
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
  if (req.method === 'PUT' && kind === 'sessions') {
    const body = await readBody(req)
    JSON.parse(body.toString('utf8'))
    saveSession(folders.sessions, id, body, searchParams.has('new'))
    sendJson(res, 200, { saved: true })
    return
  }
  sendJson(res, 404, { error: `No ${kind} for ${id}.` })
}

export const earCheckPlugin = (): Plugin => {
  const handler = createEarCheckHandler(foldersFromEnv())
  const use = (middlewares: Connect.Server): void => {
    middlewares.use(EAR_CHECK_PATH, (req, res) => {
      handler(req, res).catch((err: unknown) => sendJson(res, 500, { error: String(err) }))
    })
  }
  return {
    name: 'ear-check',
    configureServer: ({ middlewares }) => use(middlewares),
    configurePreviewServer: ({ middlewares }) => use(middlewares),
  }
}
