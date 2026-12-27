import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createLightPersonMask, WorkerPersonMask } from './worker-person-mask'

const FILES_URL = 'https://files.test'
const FRAME_MS = 16

/** Stands in for the browser's Worker; the test answers for it. */
const createFakeWorker = () => ({
  postMessage: vi.fn(),
  terminate: vi.fn(),
  onmessage: (_event: { data: unknown }): void => undefined,
  onerror: (_event: { message: string }): void => undefined,
})
type FakeWorker = ReturnType<typeof createFakeWorker>

/** A copied frame, which remembers what it is a copy of. */
class FakeVideoFrame {
  close = vi.fn()
  constructor(readonly image: unknown) {}
}

let workers: FakeWorker[] = []

const video = (): HTMLVideoElement => Object.create(null)
const newestWorker = (): FakeWorker => {
  const worker = workers.at(-1)
  if (!worker) throw new Error('No worker was started')
  return worker
}
const answer = (data: unknown): void => newestWorker().onmessage({ data })
const sentFrames = (): FakeVideoFrame[] =>
  newestWorker().postMessage.mock.calls.map(([request]) => request).filter(({ type }) => type === 'frame').map(({ frame }) => frame)
const answerFrame = (index: number, value = 255): void =>
  answer({ type: 'mask', frame: sentFrames()[index], mask: { data: new Uint8Array(4).fill(value), width: 2, height: 2 }, people: [] })

const startReady = (): WorkerPersonMask => {
  const source = new WorkerPersonMask(FILES_URL)
  source.start()
  answer({ type: 'ready' })
  return source
}

beforeEach(() => {
  workers = []
  // eslint-disable-next-line prefer-arrow/prefer-arrow-functions -- called with `new`, which an arrow function cannot be
  vi.stubGlobal('Worker', vi.fn(function () {
    const worker = createFakeWorker()
    workers.push(worker)
    return worker
  }))
  vi.stubGlobal('VideoFrame', FakeVideoFrame)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('WorkerPersonMask', () => {
  it('starts no worker, so downloads nothing, until it is started', () => {
    const source = new WorkerPersonMask(FILES_URL)
    source.update(video(), FRAME_MS)
    expect(workers).toHaveLength(0)
    source.start()
    source.start()
    expect(workers).toHaveLength(1)
    expect(newestWorker().postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'open', filesUrl: FILES_URL }, [])
  })

  it('starts the light model without the bucket, which it has no files in, and never downloads it ahead of time', () => {
    const source = createLightPersonMask()
    source.preload()
    expect(workers).toHaveLength(0)
    source.start()
    expect(workers).toHaveLength(1)
    answer({ type: 'ready' })
    expect(source.getState()).toEqual({ status: 'ready' })
  })

  it('reports the download, and sends no frame before the model is ready', () => {
    const source = new WorkerPersonMask(FILES_URL)
    const onChange = vi.fn()
    source.subscribe(onChange)
    source.start()
    answer({ type: 'progress', loaded: 5, total: 10 })
    expect(source.getState()).toEqual({ status: 'loading', loaded: 5, total: 10 })
    expect(onChange).toHaveBeenCalledTimes(2)
    source.update(video(), FRAME_MS)
    expect(sentFrames()).toHaveLength(0)
  })

  it('holds its code when the network is back, if it could not once the model was ready', async () => {
    const listeners = new Set<() => void>()
    const addEventListener = vi.fn((_type: string, listener: () => void) => void listeners.add(listener))
    vi.stubGlobal('window', { addEventListener })
    const source = new WorkerPersonMask(FILES_URL)
    const prepare = vi.spyOn(source, 'prepareOffline').mockResolvedValue(false)
    source.start()
    answer({ type: 'ready' })
    source.stop()
    source.start()
    answer({ type: 'ready' })
    await vi.waitFor(() => expect(addEventListener).toHaveBeenCalledTimes(2))
    // One function both times, which a browser adds only once.
    expect(listeners.size).toBe(1)
    prepare.mockResolvedValue(true)
    listeners.forEach((listener) => listener())
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(3))
    expect(addEventListener).toHaveBeenCalledTimes(2)
  })

  it('skips the frames that arrive while the model is busy instead of queueing them', () => {
    const source = startReady()
    const [first, second, third, fourth] = [video(), video(), video(), video()]
    source.update(first, FRAME_MS)
    source.update(second, FRAME_MS)
    source.update(third, FRAME_MS)
    expect(sentFrames().map(({ image }) => image)).toEqual([first])
    answerFrame(0)
    expect(sentFrames()).toHaveLength(1)
    source.update(fourth, FRAME_MS)
    expect(sentFrames().map(({ image }) => image)).toEqual([first, fourth])
  })

  it('hands back each frame with its mask, and closes it once the next one replaces it', () => {
    const source = startReady()
    source.update(video(), FRAME_MS)
    expect(source.getLatest()).toBeNull()
    answerFrame(0, 200)
    const [first] = sentFrames()
    const latest = source.getLatest()
    expect(latest?.frame).toBe(first)
    expect(latest?.mask instanceof THREE.DataTexture && [...latest.mask.image.data ?? []]).toEqual([200, 200, 200, 200])
    source.update(video(), FRAME_MS)
    expect(first?.close).not.toHaveBeenCalled()
    answerFrame(1)
    expect(first?.close).toHaveBeenCalledOnce()
    expect(source.getLatest()?.frame).toBe(sentFrames()[1])
  })

  it('hands on each person of the mask on their own, and nobody with an empty mask', () => {
    const source = startReady()
    const person = { box: [0, 0, 0.5, 1], cells: { data: new Uint8Array(4).fill(255), width: 2, height: 2 } }
    source.update(video(), FRAME_MS)
    answer({ type: 'mask', frame: sentFrames()[0], mask: { data: new Uint8Array(4).fill(255), width: 2, height: 2 }, people: [person] })
    expect(source.getLatest()?.people).toEqual([person])
    source.update(video(), FRAME_MS)
    // The mask of the last person stays for their fade out, but there is nobody to follow.
    answer({ type: 'mask', frame: sentFrames()[1], mask: { data: new Uint8Array(4), width: 2, height: 2 }, people: [] })
    expect(source.getLatest()?.hasPeople).toBe(false)
    expect(source.getLatest()?.people).toEqual([])
  })

  it('ignores an answer whose people are not shapes', () => {
    const source = startReady()
    source.update(video(), FRAME_MS)
    answer({ type: 'mask', frame: sentFrames()[0], mask: { data: new Uint8Array(4).fill(255), width: 2, height: 2 }, people: [{ box: [0, 0, 1], cells: null }] })
    expect(source.getLatest()).toBeNull()
  })

  it('has no mask once the camera is gone, not even one that was still being made', () => {
    const source = startReady()
    source.update(video(), FRAME_MS)
    answerFrame(0)
    source.update(video(), FRAME_MS)
    source.update(null, FRAME_MS)
    expect(source.getLatest()).toBeNull()
    answerFrame(1)
    expect(source.getLatest()).toBeNull()
    sentFrames().forEach(({ close }) => expect(close).toHaveBeenCalledOnce())
  })

  it.each(['no-webgpu', 'download'])('reports a %s failure, and goes on taking frames without a mask', (reason) => {
    const source = startReady()
    source.update(video(), FRAME_MS)
    answerFrame(0)
    answer({ type: 'failed', reason, message: 'What went wrong' })
    expect(source.getState()).toEqual({ status: 'failed', reason, message: 'What went wrong' })
    expect(newestWorker().terminate).toHaveBeenCalledOnce()
    expect(sentFrames()[0]?.close).toHaveBeenCalledOnce()
    expect(() => source.update(video(), FRAME_MS)).not.toThrow()
    expect(source.getLatest()).toBeNull()
    source.start()
    expect(workers).toHaveLength(2)
    expect(source.getState().status).toBe('loading')
  })

  it('reports a worker that crashes, cannot start, or has no address to download from', () => {
    const crashed = startReady()
    newestWorker().onerror({ message: 'Out of memory' })
    expect(crashed.getState()).toEqual({ status: 'failed', reason: 'worker', message: 'Out of memory' })
    const noAddress = new WorkerPersonMask('')
    noAddress.start()
    expect(noAddress.getState()).toMatchObject({ status: 'failed', reason: 'no-address' })
    vi.stubGlobal('Worker', undefined)
    const noWorker = new WorkerPersonMask(FILES_URL)
    noWorker.start()
    expect(noWorker.getState()).toMatchObject({ status: 'failed', reason: 'worker' })
  })

  it('reports a worker that stops answering, after two seconds once there has been a mask', () => {
    const source = startReady()
    for (let ms = 0; ms < 10_000; ms += 100) source.update(video(), 100)
    expect(source.getState().status).toBe('ready')
    answerFrame(0)
    for (let ms = 0; ms < 2000; ms += 100) source.update(video(), 100)
    expect(source.getState().status).toBe('ready')
    source.update(video(), 100)
    expect(source.getState()).toMatchObject({ status: 'failed', reason: 'timeout' })
  })

  it('makes no second mask of the same picture, and does not count waiting for the next one', () => {
    const source = startReady()
    const camera = video()
    source.update(camera, FRAME_MS, 5)
    answerFrame(0)
    for (let ms = 0; ms < 5000; ms += 100) source.update(camera, 100, 5)
    expect([sentFrames().length, source.getState().status, source.getLatest()?.arrivedAt]).toEqual([1, 'ready', 5])
    source.update(camera, FRAME_MS, 21)
    expect(sentFrames()).toHaveLength(2)
  })

  it('does not take a long pause between frames, or a slow download that still moves, for a stuck worker', () => {
    const source = new WorkerPersonMask(FILES_URL)
    source.start()
    for (let i = 0; i < 1000; i++) {
      source.update(null, 100)
      if (i % 100 === 0) answer({ type: 'progress', loaded: i, total: 1000 })
    }
    expect(source.getState().status).toBe('loading')
    answer({ type: 'ready' })
    source.update(video(), FRAME_MS)
    source.update(video(), 3_600_000)
    expect(source.getState().status).toBe('ready')
  })

  it('stops the worker and closes the frame when stopped, and can start again', () => {
    const source = startReady()
    source.update(video(), FRAME_MS)
    answerFrame(0)
    source.stop()
    expect(newestWorker().terminate).toHaveBeenCalledOnce()
    expect(sentFrames()[0]?.close).toHaveBeenCalledOnce()
    expect([source.getState(), source.getLatest()]).toEqual([{ status: 'idle' }, null])
    source.start()
    expect(workers).toHaveLength(2)
  })

  /** A GPU with these features, and nothing downloaded yet. */
  const stubGpu = (features: string[]): void => {
    vi.stubGlobal('navigator', { gpu: { requestAdapter: async () => ({ features: new Set(features) }) } })
    vi.stubGlobal('caches', { has: async () => false })
  }
  /** Picked while the background download is on its way, whose worker is returned. */
  const startDuringPreload = async (): Promise<{ source: WorkerPersonMask; preloader: FakeWorker }> => {
    const source = new WorkerPersonMask(FILES_URL)
    source.preload()
    await vi.waitFor(() => expect(workers).toHaveLength(1))
    const preloader = newestWorker()
    source.start()
    return { source, preloader }
  }

  it('follows a background download once the GPU has passed its check, then opens the model', async () => {
    stubGpu(['shader-f16'])
    const { source, preloader } = await startDuringPreload()
    preloader.onmessage({ data: { type: 'progress', loaded: 3, total: 10 } })
    expect(source.getState()).toMatchObject({ status: 'loading', loaded: 0 })
    await vi.waitFor(() => {
      preloader.onmessage({ data: { type: 'progress', loaded: 4, total: 10 } })
      expect(source.getState()).toMatchObject({ status: 'loading', loaded: 4 })
    })
    preloader.onmessage({ data: { type: 'downloaded' } })
    await vi.waitFor(() => expect(newestWorker().postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'open', filesUrl: FILES_URL }, []))
  })

  it('stops the background download on a GPU that cannot run the model, with no progress that would open the camera', async () => {
    stubGpu([])
    const { source, preloader } = await startDuringPreload()
    const seen: unknown[] = []
    source.subscribe(() => seen.push(source.getState()))
    preloader.onmessage({ data: { type: 'progress', loaded: 3, total: 10 } })
    await vi.waitFor(() => expect(preloader.terminate).toHaveBeenCalledOnce())
    expect(seen).toEqual([expect.objectContaining({ status: 'failed', reason: 'no-shader-f16' })])
    expect(newestWorker().postMessage).not.toHaveBeenCalled()
  })

  it('downloads by itself on a retry after waiting for a background download that stalled', async () => {
    stubGpu(['shader-f16'])
    const source = new WorkerPersonMask(FILES_URL)
    source.preload()
    await vi.waitFor(() => expect(workers).toHaveLength(1))
    const preloader = newestWorker()
    source.start()
    expect(newestWorker().postMessage).not.toHaveBeenCalled()
    for (let waited = 0; waited <= 60_000; waited += 100) source.update(null, 100)
    expect(source.getState()).toMatchObject({ status: 'failed', reason: 'timeout' })
    source.start()
    expect(newestWorker().postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'open', filesUrl: FILES_URL }, [])
    await vi.waitFor(() => expect(preloader.terminate).toHaveBeenCalledOnce())
  })
})
