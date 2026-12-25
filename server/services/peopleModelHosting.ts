import { createHash } from 'crypto'
import fs from 'fs'
import path from 'path'
import { brotliCompressSync, constants } from 'zlib'
import { PEOPLE_MODEL_FILES } from '../../src/config/peopleModel.config.js'
import type { HostedFile, PeopleModelFileId } from '../../src/config/peopleModel.config.js'
import type { StorageService } from './StorageService.js'

// The logic behind scripts/upload-people-model.js, kept here so vitest covers it.

const ROOT = path.join(import.meta.dirname, '../..')
const ORT_DIST = path.join(ROOT, 'node_modules/onnxruntime-web/dist')
const LICENSES = path.join(ROOT, 'public/licenses')
const ONE_YEAR_SECONDS = 31536000

/** Where the app runs: production (fractaleyez.com redirects to www) and `pnpm dev`. */
export const APP_ORIGINS: readonly string[] = ['https://www.fractaleyez.com', 'http://localhost:3000']

export type LocalFile = { file: HostedFile; body: Buffer }

/** Where each file is on this machine. The model is never committed, so its path comes from the caller. */
export const localPaths = (modelPath: string): Record<PeopleModelFileId, string> => ({
  model: modelPath,
  modelNotice: path.join(LICENSES, 'rf-detr.txt'),
  ortWasm: path.join(ORT_DIST, path.basename(PEOPLE_MODEL_FILES.ortWasm.key)),
  ortModule: path.join(ORT_DIST, path.basename(PEOPLE_MODEL_FILES.ortModule.key)),
  ortNotice: path.join(LICENSES, 'onnxruntime-web.txt'),
})

const sha256Of = (body: Uint8Array): string => createHash('sha256').update(body).digest('hex')

/** Throws unless the bytes are the pinned ones: a key is cached for a year, so a wrong file can't be corrected in place. */
export const assertPinned = (file: HostedFile, body: Buffer, from: string): void => {
  const sha256 = sha256Of(body)
  if (sha256 === file.sha256 && body.length === file.size) return
  throw new Error(`${from} is not the pinned ${path.posix.basename(file.key)}
  expected ${file.size} bytes, SHA-256 ${file.sha256}
  found    ${body.length} bytes, SHA-256 ${sha256}`)
}

/** Every file, read and checked, so one bad file stops the run before anything is uploaded. */
export const readPeopleModelFiles = (modelPath: string): LocalFile[] => {
  const paths = localPaths(modelPath)
  return (Object.keys(PEOPLE_MODEL_FILES) as PeopleModelFileId[]).map((id) => {
    const file = PEOPLE_MODEL_FILES[id]
    const body = fs.readFileSync(paths[id])
    assertPinned(file, body, paths[id])
    return { file, body }
  })
}

/** The bytes the bucket stores. At the highest level the runtime file takes about a minute, once per version. */
export const packedBody = ({ file, body }: LocalFile): Buffer => {
  if (file.encoding !== 'br') return body
  return brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } })
}

/** Uploads what the bucket doesn't have yet, and returns the uploaded keys. */
export const uploadMissing = async (
  files: readonly LocalFile[],
  storage: Pick<StorageService, 'objectExists' | 'putObject'>,
  log: (line: string) => void,
): Promise<string[]> => {
  const uploaded: string[] = []
  for (const local of files) {
    const { file } = local
    if (await storage.objectExists(file.key)) {
      log(`Skipping (already in R2): ${file.key}`)
      continue
    }
    const url = await storage.putObject(file.key, packedBody(local), file.contentType, file.encoding)
    uploaded.push(file.key)
    log(`Uploaded: ${url}`)
  }
  return uploaded
}

/** Fetches a hosted file as a page on `origin` would, and returns what is wrong with the answer (nothing when it is fine). */
export const findHostingProblems = async (
  file: HostedFile,
  url: string,
  origin: string,
  fetchFile: typeof fetch = fetch,
): Promise<string[]> => {
  // Ask for Brotli like a browser: when the first request doesn't, the CDN caches the unpacked file and sends that to everyone.
  const response = await fetchFile(url, { headers: { Origin: origin, 'Accept-Encoding': 'br' } })
  if (response.status !== 200) {
    await response.body?.cancel()
    return [`status ${response.status}`]
  }

  const { headers } = response
  const problems: string[] = []
  const allowed = headers.get('access-control-allow-origin')
  if (allowed !== '*' && allowed !== origin) problems.push(`CORS: access-control-allow-origin is ${allowed ?? 'missing'}`)

  const contentType = headers.get('content-type')
  if (contentType !== file.contentType) problems.push(`content type is ${contentType ?? 'missing'}, not ${file.contentType}`)

  const cacheControl = headers.get('cache-control') ?? ''
  const maxAge = Number(/(?:^|[\s,])max-age=(\d+)/.exec(cacheControl)?.[1] ?? 0)
  if (maxAge < ONE_YEAR_SECONDS || !cacheControl.includes('immutable')) problems.push(`cache life is "${cacheControl}", not a year and immutable`)

  // A CDN that unpacked the file, or packed it again itself, no longer sends the stored length.
  const sent = headers.get('content-length')
  if (file.encoding && (headers.get('content-encoding') !== file.encoding || Number(sent) !== file.transferSize)) {
    problems.push(`not sent as stored (${file.encoding}, ${file.transferSize} bytes) but ${headers.get('content-encoding') ?? 'unpacked'}, ${sent ?? 'unknown'} bytes: purge it from the CDN's cache`)
  }

  const body = new Uint8Array(await response.arrayBuffer())
  if (body.length !== file.size) {
    problems.push(`size is ${body.length} bytes, not ${file.size}`)
    return problems
  }
  const sha256 = sha256Of(body)
  if (sha256 !== file.sha256) problems.push(`SHA-256 is ${sha256}, not ${file.sha256}`)
  return problems
}

/** Checks every file from every app origin, one line each. True when all of them are fine. */
export const verifyHosting = async (
  buildPublicUrl: (key: string) => string,
  log: (line: string) => void,
  fetchFile: typeof fetch = fetch,
): Promise<boolean> => {
  let ok = true
  for (const origin of APP_ORIGINS) {
    log(`From ${origin}`)
    for (const file of Object.values(PEOPLE_MODEL_FILES)) {
      const problems = await findHostingProblems(file, buildPublicUrl(file.key), origin, fetchFile)
        .catch((err: unknown) => [`request failed: ${err instanceof Error ? err.message : String(err)}`])
      if (problems.length > 0) ok = false
      log(`  ${problems.length > 0 ? 'FAIL' : 'ok  '} ${file.key}${problems.map((problem) => `\n         ${problem}`).join('')}`)
    }
  }
  return ok
}
