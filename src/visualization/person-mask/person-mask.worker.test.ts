import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { loadModelFiles } from './model-cache'

vi.mock('./model-cache', () => ({ loadModelFiles: vi.fn() }))
vi.mock('./people-model', () => ({ openPeopleModel: vi.fn(), throttled: (report: unknown) => report }))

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
