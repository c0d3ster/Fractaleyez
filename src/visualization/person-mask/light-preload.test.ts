import { afterEach, describe, expect, it, vi } from 'vitest'

import { preloadLightModel } from './light-preload'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('preloadLightModel', () => {
  it('downloads both files, and ends quietly when one fails', async () => {
    const fetchFile = vi.fn(async () => new Response('file')).mockRejectedValueOnce(new Error('offline'))
    vi.stubGlobal('fetch', fetchFile)
    vi.stubGlobal('navigator', {})
    await expect(preloadLightModel()).resolves.toBeUndefined()
    expect(fetchFile).toHaveBeenCalledTimes(2)
  })

  it.each([{ saveData: true }, { type: 'cellular' }])('downloads nothing on a connection like %o', async (connection) => {
    vi.stubGlobal('fetch', vi.fn())
    vi.stubGlobal('navigator', { connection })
    await preloadLightModel()
    expect(fetch).not.toHaveBeenCalled()
  })
})
