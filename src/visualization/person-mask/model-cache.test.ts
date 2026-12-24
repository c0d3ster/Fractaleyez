import { createHash } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isModelCached, loadModelFiles, MODEL_CACHE_NAME } from './model-cache'

type TestFile = { key: string; size: number; sha256: string; contentType: string; unpacked?: { size: number; sha256: string } }

const { FILES } = vi.hoisted((): { FILES: Record<'model' | 'ortWasm' | 'ortModule', TestFile> } => ({
  FILES: {
    model: { key: 'm/people.onnx', size: 3, sha256: '', contentType: 'application/octet-stream' },
    ortWasm: { key: 'r/ort.wasm', size: 2, sha256: '', contentType: 'application/wasm' },
    ortModule: { key: 'r/ort.mjs', size: 1, sha256: '', contentType: 'text/javascript' },
  },
}))
vi.mock('../../config/peopleModel.config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../config/peopleModel.config')>()),
  PEOPLE_MODEL_FILES: FILES,
}))

const FILES_URL = 'https://files.test'
const BYTES: Record<string, number[]> = { [`${FILES_URL}/m/people.onnx`]: [1, 2, 3], [`${FILES_URL}/r/ort.wasm`]: [4, 5], [`${FILES_URL}/r/ort.mjs`]: [6] }
const [MODEL_URL = '', WASM_URL = '', MODULE_URL = ''] = Object.keys(BYTES)
const shaOf = (bytes: number[]): string => createHash('sha256').update(new Uint8Array(bytes)).digest('hex')

let stores: Map<string, Map<string, Response>>
let online: typeof fetch
const offline = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))

const cacheOf = (name: string) => {
  const store = stores.get(name) ?? new Map<string, Response>()
  stores.set(name, store)
  return {
    match: async (url: string) => store.get(url)?.clone(),
    put: async (url: string, response: Response) => void store.set(url, response),
  }
}
const load = async (): Promise<number[][]> => {
  const { model, ortWasm, ortModule } = await loadModelFiles(FILES_URL, vi.fn())
  return [model, ortWasm, ortModule].map((bytes) => [...bytes])
}

beforeEach(() => {
  stores = new Map()
  FILES.model.sha256 = shaOf([1, 2, 3])
  FILES.ortWasm.sha256 = shaOf([4, 5])
  FILES.ortModule.sha256 = shaOf([6])
  online = vi.fn(async (url) => new Response(new Uint8Array(BYTES[String(url)] ?? [])))
  offline.mockClear()
  vi.stubGlobal('fetch', online)
  vi.stubGlobal('caches', {
    open: async (name: string) => cacheOf(name),
    has: async (name: string) => stores.has(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('loadModelFiles', () => {
  it('needs no network once every file was downloaded before', async () => {
    const files = await load()
    expect(await isModelCached(FILES_URL)).toBe(true)
    vi.stubGlobal('fetch', offline)
    expect(await load()).toEqual(files)
    expect(offline).not.toHaveBeenCalled()
  })

  it('counts every file in the progress, and reports cached ones as one finished step', async () => {
    const onProgress = vi.fn()
    await loadModelFiles(FILES_URL, onProgress)
    expect(onProgress.mock.lastCall).toEqual([6, 6])
    onProgress.mockClear()
    await loadModelFiles(FILES_URL, onProgress)
    expect(onProgress.mock.calls).toEqual([[6, 6]])
  })

  it('unpacks a packed file once, and keeps it unpacked', async () => {
    const header = new TextEncoder().encode(JSON.stringify({ format: 'pack8', version: 1, size: 3, tensors: [] }))
    const packed = [header.length, 0, 0, 0, ...header, 1, 2, 3]
    const plain = FILES.model
    FILES.model = { ...plain, size: packed.length, sha256: shaOf(packed), unpacked: { size: 3, sha256: shaOf([1, 2, 3]) } }
    try {
      vi.resetModules()
      const cache = await import('./model-cache')
      vi.stubGlobal('fetch', vi.fn(async (url) => new Response(new Uint8Array(url === MODEL_URL ? packed : BYTES[String(url)] ?? []))))
      expect([...(await cache.loadModelFiles(FILES_URL, vi.fn())).model]).toEqual([1, 2, 3])
      vi.stubGlobal('fetch', offline)
      expect([...(await cache.loadModelFiles(FILES_URL, vi.fn())).model]).toEqual([1, 2, 3])
      expect(offline).not.toHaveBeenCalled()
      vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array(packed.length))))
      stores.clear()
      await expect(cache.loadModelFiles(FILES_URL, vi.fn())).rejects.toMatchObject({ reason: 'download' })
    } finally {
      FILES.model = plain
      vi.resetModules()
    }
  })

  it('never takes a cut-off download for a cached one, and gets only what is missing the next time', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url) => new Response(new Uint8Array(url === MODEL_URL ? [1, 2] : BYTES[String(url)] ?? []))))
    await expect(load()).rejects.toMatchObject({ reason: 'download' })
    await vi.waitFor(() => expect([...stores.get(MODEL_CACHE_NAME)?.keys() ?? []].sort()).toEqual([MODULE_URL, WASM_URL].sort()))
    expect(await isModelCached(FILES_URL)).toBe(false)
    vi.stubGlobal('fetch', online)
    await load()
    expect(vi.mocked(online).mock.calls.map(([url]) => url)).toEqual([MODEL_URL])
    expect(await isModelCached(FILES_URL)).toBe(true)
  })

  it('downloads a stored file of the wrong size again, and does not store one with the wrong content', async () => {
    await load()
    stores.get(MODEL_CACHE_NAME)?.set(WASM_URL, new Response(new Uint8Array([4])))
    expect((await load())[1]).toEqual([4, 5])
    stores.clear()
    FILES.model.sha256 = shaOf([9])
    await load()
    expect(await isModelCached(FILES_URL)).toBe(false)
  })

  it('downloads a stored file of the right size but the wrong content again', async () => {
    await load()
    stores.get(MODEL_CACHE_NAME)?.set(WASM_URL, new Response(new Uint8Array([9, 9])))
    vi.mocked(online).mockClear()
    expect((await load())[1]).toEqual([4, 5])
    expect(vi.mocked(online).mock.calls.map(([url]) => url)).toEqual([WASM_URL])
  })

  it('replaces the files of an older version, and leaves other caches alone', async () => {
    cacheOf('fractaleyez-people-model-old-1.0.0')
    cacheOf('fractaleyez-particle-sprites-v1')
    await load()
    expect([...stores.keys()].sort()).toEqual(['fractaleyez-particle-sprites-v1', MODEL_CACHE_NAME].sort())
  })

  it('still hands over the files when they cannot be stored', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.stubGlobal('caches', { open: async () => ({ match: async () => undefined, put: async () => { throw new Error('Quota') } }), keys: async () => [] })
    expect(await load()).toEqual(Object.values(BYTES))
    vi.stubGlobal('caches', undefined)
    expect(await load()).toEqual(Object.values(BYTES))
    expect(await isModelCached(FILES_URL)).toBe(false)
  })
})

describe('isModelCached', () => {
  it('requests and creates nothing for a viewer who never downloaded the model', async () => {
    expect(await isModelCached(FILES_URL)).toBe(false)
    expect([vi.mocked(online).mock.calls.length, stores.size]).toEqual([0, 0])
  })
})
