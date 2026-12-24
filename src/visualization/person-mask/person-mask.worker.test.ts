import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MaskError } from './mask-error'
import { loadModelFiles } from './model-cache'
import { checkGpu } from './people-model'

vi.mock('./model-cache', () => ({ loadModelFiles: vi.fn() }))
vi.mock('./people-model', () => ({ checkGpu: vi.fn(), openPeopleModel: vi.fn(), throttled: (report: unknown) => report }))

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
  it('downloads nothing on a GPU that cannot run the model', async () => {
    vi.mocked(checkGpu).mockRejectedValue(new MaskError('no-shader-f16', 'This GPU has no 16-bit shaders (shader-f16)'))
    scope.onmessage({ data: { type: 'download', filesUrl: 'https://files.test' } })
    await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledOnce())
    expect(scope.postMessage.mock.calls[0]?.[0]).toMatchObject({ type: 'failed' })
    expect(loadModelFiles).not.toHaveBeenCalled()
  })

  it('downloads the files once the GPU is known to work', async () => {
    vi.mocked(checkGpu).mockResolvedValue(undefined)
    scope.onmessage({ data: { type: 'download', filesUrl: 'https://files.test' } })
    await vi.waitFor(() => expect(scope.postMessage).toHaveBeenCalledWith({ type: 'downloaded' }, expect.anything()))
    expect(loadModelFiles).toHaveBeenCalledOnce()
  })
})
