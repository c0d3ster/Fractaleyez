import { afterEach, describe, expect, it, vi } from 'vitest'

import { downloadFile } from './download'

const answer = (body: BodyInit | null, init?: ResponseInit): void => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, init)))
}
const URL_OF_FILE = 'https://files.test/models/people.onnx'

afterEach(() => vi.unstubAllGlobals())

describe('downloadFile', () => {
  it('hands over the bytes and counts them as they come', async () => {
    answer(new Uint8Array([1, 2, 3]))
    const onBytes = vi.fn()
    expect([...await downloadFile(URL_OF_FILE, 3, onBytes)]).toEqual([1, 2, 3])
    expect(onBytes.mock.calls.flat().reduce((sum, bytes) => sum + bytes, 0)).toBe(3)
  })

  it.each([
    ['an HTTP error', 'gone', { status: 404 }, 'HTTP 404'],
    ['a web page', '<html>', { headers: { 'content-type': 'text/html' } }, 'web page'],
    ['a file cut short', 'ab', {}, '2 of 3 bytes'],
    ['a file that is too large', 'abcd', {}, 'larger than 3 bytes'],
  ])('fails on %s', async (_name, body, init, problem) => {
    answer(body, init)
    await expect(downloadFile(URL_OF_FILE, 3, vi.fn())).rejects.toMatchObject({ reason: 'download', message: expect.stringContaining(problem) })
  })

  it('fails when the network does, naming the file', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(downloadFile(URL_OF_FILE, 3, vi.fn())).rejects.toMatchObject({ reason: 'download', message: 'Could not download people.onnx: Failed to fetch' })
  })
})
