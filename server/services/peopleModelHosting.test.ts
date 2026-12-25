import { describe, it, expect, vi } from 'vitest'
import { createHash } from 'crypto'
import fs from 'fs'
import path from 'path'
import { brotliDecompressSync } from 'zlib'
import { ORT_PREFIX, ORT_VERSION, PEOPLE_MODEL_FILES } from '../../src/config/peopleModel.config.js'
import type { HostedFile } from '../../src/config/peopleModel.config.js'
import {
  APP_ORIGINS, assertPinned, findHostingProblems, localPaths, readPeopleModelFiles, uploadMissing, verifyHosting,
} from './peopleModelHosting.js'

const BODY = Buffer.from('model bytes')
const FILE: HostedFile = {
  key: 'models/test/1/test.onnx',
  size: BODY.length,
  sha256: createHash('sha256').update(BODY).digest('hex'),
  contentType: 'application/octet-stream',
}
const [ORIGIN = ''] = APP_ORIGINS
const GOOD_HEADERS = {
  'access-control-allow-origin': '*',
  'content-type': FILE.contentType,
  'cache-control': 'public, max-age=31536000, immutable',
}

const answer = (headers: Record<string, string>, body = 'model bytes', status = 200): typeof fetch =>
  async () => new Response(body, { status, headers })

describe('people model manifest', () => {
  it('matches the installed ONNX Runtime files and the notices, byte for byte', () => {
    const { model: _model, ...paths } = localPaths('unused')
    Object.entries(paths).forEach(([id, file]) => {
      const pinned = PEOPLE_MODEL_FILES[id as keyof typeof paths]
      expect(() => assertPinned(pinned, fs.readFileSync(file), file)).not.toThrow()
    })
  })

  it('has the ONNX Runtime version package.json pins', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../package.json'), 'utf8')) as {
      dependencies: Record<string, string>
    }
    expect(pkg.dependencies['onnxruntime-web']).toBe(ORT_VERSION)
  })

  it('versions the model by its own hash and keeps the runtime in one folder', () => {
    const { model, ortWasm, ortModule } = PEOPLE_MODEL_FILES
    expect(model.key).toContain(`/${model.sha256.slice(0, 12)}/`)
    expect(ortWasm.key.startsWith(ORT_PREFIX)).toBe(true)
    expect(ortModule.key.startsWith(ORT_PREFIX)).toBe(true)
  })
})

describe('readPeopleModelFiles', () => {
  it('refuses a model file that is not the pinned one', () => {
    const wrongModel = path.join(import.meta.dirname, '../../package.json')
    expect(() => readPeopleModelFiles(wrongModel)).toThrow(/is not the pinned seg-nano-fp16\.pack8/)
  })
})

describe('uploadMissing', () => {
  it('uploads each file once, then nothing on a second run', async () => {
    const bucket = new Set<string>()
    const storage = {
      objectExists: vi.fn(async (key: string) => bucket.has(key)),
      putObject: vi.fn(async (key: string) => {
        bucket.add(key)
        return `https://files.test/${key}`
      }),
    }
    const files = [{ file: FILE, body: BODY }]

    expect(await uploadMissing(files, storage, vi.fn())).toEqual([FILE.key])
    expect(storage.putObject).toHaveBeenCalledWith(FILE.key, BODY, FILE.contentType, undefined)
    expect(await uploadMissing(files, storage, vi.fn())).toEqual([])
    expect(storage.putObject).toHaveBeenCalledTimes(1)
  })

  it('stores a file marked br compressed, and says so', async () => {
    const storage = { objectExists: vi.fn(async () => false), putObject: vi.fn(async (key: string, _body: Buffer) => key) }
    await uploadMissing([{ file: { ...FILE, encoding: 'br' }, body: BODY }], storage, vi.fn())
    expect(storage.putObject).toHaveBeenCalledWith(FILE.key, expect.any(Buffer), FILE.contentType, 'br')
    const [, stored = Buffer.alloc(0)] = storage.putObject.mock.lastCall ?? []
    expect(brotliDecompressSync(stored)).toEqual(BODY)
  })
})

describe('findHostingProblems', () => {
  const check = (fetchFile: typeof fetch): Promise<string[]> => findHostingProblems(FILE, 'https://files.test/x', ORIGIN, fetchFile)

  it('sends the origin and accepts a file served as uploaded', async () => {
    const fetchFile = vi.fn(answer(GOOD_HEADERS))
    expect(await check(fetchFile)).toEqual([])
    expect(fetchFile).toHaveBeenCalledWith('https://files.test/x', { headers: expect.objectContaining({ Origin: ORIGIN }) })
  })

  it('asks for Brotli, so the CDN does not cache the unpacked file', async () => {
    const fetchFile = vi.fn(answer(GOOD_HEADERS))
    await check(fetchFile)
    expect(fetchFile).toHaveBeenCalledWith('https://files.test/x', { headers: expect.objectContaining({ 'Accept-Encoding': 'br' }) })
  })

  it.each([
    ['accepts a packed file sent as stored', { 'content-encoding': 'br', 'content-length': '7' }, 0],
    ['reports a packed file sent unpacked', {}, 1],
    ['reports a packed file the CDN packed again', { 'content-encoding': 'br' }, 1],
  ])('%s', async (_name, headers, count) => {
    const packed: HostedFile = { ...FILE, encoding: 'br', transferSize: 7 }
    const problems = await findHostingProblems(packed, 'https://files.test/x', ORIGIN, answer({ ...GOOD_HEADERS, ...headers }))
    expect(problems).toHaveLength(count)
    problems.forEach((problem) => expect(problem).toContain('not sent as stored'))
  })

  it('accepts CORS for exactly this origin', async () => {
    expect(await check(answer({ ...GOOD_HEADERS, 'access-control-allow-origin': ORIGIN }))).toEqual([])
  })

  it.each([
    ['a missing file', answer({}, 'gone', 404), 'status 404'],
    ['no CORS header', answer({ 'content-type': FILE.contentType, 'cache-control': GOOD_HEADERS['cache-control'] }), 'CORS'],
    ['CORS for another origin', answer({ ...GOOD_HEADERS, 'access-control-allow-origin': 'https://other.test' }), 'CORS'],
    ['a wrong content type', answer({ ...GOOD_HEADERS, 'content-type': 'text/html' }), 'content type'],
    ['a short cache life', answer({ ...GOOD_HEADERS, 'cache-control': 'public, max-age=14400, immutable' }), 'cache life'],
    ['a shared-cache life only', answer({ ...GOOD_HEADERS, 'cache-control': 's-max-age=31536000, immutable' }), 'cache life'],
    ['a wrong size', answer(GOOD_HEADERS, 'short'), 'size is 5 bytes'],
    ['wrong bytes of the right size', answer(GOOD_HEADERS, 'model bytez'), 'SHA-256 is'],
  ])('reports %s', async (_name, fetchFile, problem) => {
    const problems = await check(fetchFile)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain(problem)
  })
})

describe('verifyHosting', () => {
  it('checks every file from every app origin, and fails when a request does', async () => {
    const fetchFile = vi.fn<typeof fetch>(async () => {
      throw new Error('offline')
    })
    const lines: string[] = []
    expect(await verifyHosting((key) => `https://files.test/${key}`, (line) => lines.push(line), fetchFile)).toBe(false)
    expect(fetchFile).toHaveBeenCalledTimes(APP_ORIGINS.length * Object.keys(PEOPLE_MODEL_FILES).length)
    expect(lines.join('\n')).toContain('request failed: offline')
  })
})
