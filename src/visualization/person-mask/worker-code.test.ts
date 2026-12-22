import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import * as modelCache from './model-cache'
import { WorkerCode } from './worker-code'
import { WorkerPersonMask } from './worker-person-mask'

const CODE_URL = 'https://app.test/worker.js'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('code')))
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('WorkerCode', () => {
  it('starts from the file until the code is held, then from memory, and fetches it once', async () => {
    const code = new WorkerCode(new URL(CODE_URL))
    expect(code.getUrl()).toBe(CODE_URL)
    expect(await Promise.all([code.hold(), code.hold()])).toEqual([true, true])
    expect(await code.hold()).toBe(true)
    expect(code.getUrl()).toMatch(/^blob:/)
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('goes on with the file when it cannot be fetched, and tries again the next time', async () => {
    const code = new WorkerCode(new URL(CODE_URL))
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect([await code.hold(), code.getUrl()]).toEqual([false, CODE_URL])
    vi.mocked(fetch).mockResolvedValueOnce(new Response('<html>', { headers: { 'content-type': 'text/html' } }))
    expect(await code.hold()).toBe(false)
    expect(await code.hold()).toBe(true)
  })
})

describe('WorkerPersonMask.prepareOffline', () => {
  it.each([[true, 1], [false, 0]])('with the model cached: %s, requests %i files', async (isCached, requests) => {
    vi.spyOn(modelCache, 'isModelCached').mockResolvedValue(isCached)
    const mask = new WorkerPersonMask('https://files.test', new WorkerCode(new URL(CODE_URL)))
    expect(await mask.prepareOffline()).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(requests)
  })
})
