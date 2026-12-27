import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PersonShape } from './masks'
import { loadModelFiles } from './model-cache'

vi.mock('./model-cache', () => ({ loadModelFiles: vi.fn() }))
vi.mock('./people-model', () => ({ openPeopleModel: vi.fn() }))
vi.mock('./throttled', () => ({ throttled: (report: unknown) => report }))

type WorkerScope = { postMessage: ReturnType<typeof vi.fn>; onmessage: (event: { data: unknown }) => void }

let scope: WorkerScope

beforeEach(async () => {
  scope = { postMessage: vi.fn(), onmessage: () => undefined }
  vi.stubGlobal('self', scope)
  vi.resetModules()
  await import('./person-mask.worker')
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

describe('the background download', () => {
  it('gets the files without asking for the GPU, which would hold up the first look', async () => {
    const requestAdapter = vi.fn()
    vi.stubGlobal('navigator', { gpu: { requestAdapter } })
    scope.onmessage({ data: { type: 'download', filesUrl: 'https://files.test' } })
    await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledWith({ type: 'downloaded' }, expect.anything()))
    expect(loadModelFiles).toHaveBeenCalledOnce()
    expect(requestAdapter).not.toHaveBeenCalled()
  })
})

describe('a frame', () => {
  it('goes back with the mask of everyone and each person on their own, their buffers handed over, not copied', async () => {
    const { openPeopleModel } = await import('./people-model')
    const mask = { data: new Uint8Array(4), width: 2, height: 2 }
    const person: PersonShape = { box: [0, 0, 1, 1], cells: { data: new Uint8Array(4), width: 2, height: 2 } }
    vi.mocked(openPeopleModel).mockResolvedValue({ findPeople: async () => ({ mask, people: [person] }) })
    class FakeFrame {}
    vi.stubGlobal('VideoFrame', FakeFrame)
    scope.onmessage({ data: { type: 'open', filesUrl: 'https://files.test' } })
    await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledWith({ type: 'ready' }, expect.anything()))
    const frame = new FakeFrame()
    scope.onmessage({ data: { type: 'frame', frame } })
    await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledWith(
      { type: 'mask', frame, mask, people: [person] },
      { transfer: [frame, mask.data.buffer, person.cells.data.buffer] },
    ))
  })
})
