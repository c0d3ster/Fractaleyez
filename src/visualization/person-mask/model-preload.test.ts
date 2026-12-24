import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isModelCached } from './model-cache'
import { ModelPreload } from './model-preload'

vi.mock('./model-cache', () => ({ isModelCached: vi.fn() }))

const FILES_URL = 'https://files.test'

type FakeWorker = { postMessage: ReturnType<typeof vi.fn>; terminate: ReturnType<typeof vi.fn>; onmessage: (event: { data: unknown }) => void }

let workers: FakeWorker[] = []
const createPreload = (): ModelPreload => new ModelPreload({ getUrl: () => 'worker.js' })
const answer = (data: unknown): void => workers.at(-1)?.onmessage({ data })

beforeEach(() => {
  workers = []
  // eslint-disable-next-line prefer-arrow/prefer-arrow-functions -- called with `new`, which an arrow function cannot be
  vi.stubGlobal('Worker', vi.fn(function () {
    const worker: FakeWorker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: () => undefined }
    workers.push(worker)
    return worker
  }))
  vi.stubGlobal('caches', {})
  vi.stubGlobal('navigator', { gpu: {} })
  vi.mocked(isModelCached).mockReset().mockResolvedValue(false)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('ModelPreload', () => {
  it('downloads once, in a worker it ends, and lets a start that comes meanwhile follow it', async () => {
    const preload = createPreload()
    preload.start(FILES_URL)
    preload.start(FILES_URL)
    const onProgress = vi.fn()
    const joined = preload.join(onProgress)
    await vi.waitFor(() => expect(workers).toHaveLength(1))
    expect(workers[0]?.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'download', filesUrl: FILES_URL })
    answer({ type: 'progress', loaded: 3, total: 10 })
    expect(onProgress).toHaveBeenCalledExactlyOnceWith({ loaded: 3, total: 10 })
    answer({ type: 'downloaded' })
    await joined
    expect(workers[0]?.terminate).toHaveBeenCalledOnce()
    expect(preload.join(onProgress)).toBeNull()
  })

  it('ends quietly when it fails, so the real start can try', async () => {
    const preload = createPreload()
    preload.start(FILES_URL)
    const joined = preload.join(vi.fn())
    await vi.waitFor(() => expect(workers).toHaveLength(1))
    answer({ type: 'failed', reason: 'no-adapter', message: 'WebGPU found no GPU to use' })
    await expect(joined).resolves.toBeUndefined()
    expect(workers[0]?.terminate).toHaveBeenCalledOnce()
  })

  it('lets go of a stalled download when it is cancelled', async () => {
    const preload = createPreload()
    preload.start(FILES_URL)
    const joined = preload.join(vi.fn())
    await vi.waitFor(() => expect(workers).toHaveLength(1))
    preload.cancel()
    expect(preload.join(vi.fn())).toBeNull()
    await expect(joined).resolves.toBeUndefined()
    expect(workers[0]?.terminate).toHaveBeenCalledOnce()
  })

  it.each([
    ['data saver is on', { gpu: {}, connection: { saveData: true } }],
    ['the connection is mobile data', { gpu: {}, connection: { type: 'cellular' } }],
    ['the browser has no WebGPU', {}],
  ])('downloads nothing when %s', (_name, browser) => {
    vi.stubGlobal('navigator', browser)
    const preload = createPreload()
    preload.start(FILES_URL)
    expect(preload.join(vi.fn())).toBeNull()
  })

  it('starts no worker when the files are already here', async () => {
    vi.mocked(isModelCached).mockResolvedValue(true)
    const preload = createPreload()
    preload.start(FILES_URL)
    await preload.join(vi.fn())
    expect(workers).toHaveLength(0)
  })
})
