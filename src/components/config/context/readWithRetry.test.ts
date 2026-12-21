import { AxiosError } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { API_REQUEST_TIMEOUT_MS, UserSettings } from '../../../config/userSettings.config'
import { dropConfirmedSettings, isPermanentRejection, isRetryable, readWithRetry, timeoutForAttempt, withUnconfirmedSettings } from './readWithRetry'

const httpError = (status?: number): AxiosError =>
  new AxiosError('x', undefined, undefined, undefined, status === undefined ? undefined : ({ status } as AxiosError['response']))

describe('readWithRetry', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('window', { setTimeout: globalThis.setTimeout })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('keeps the first timeout and grows it per retry', () => {
    expect(timeoutForAttempt(0)).toBe(API_REQUEST_TIMEOUT_MS)
    expect(timeoutForAttempt(1)).toBeGreaterThan(timeoutForAttempt(0))
    expect(timeoutForAttempt(2)).toBeGreaterThan(timeoutForAttempt(1))
  })

  it('retries only without a response or on a 5xx', () => {
    expect(isRetryable(httpError())).toBe(true)
    expect(isRetryable(httpError(503))).toBe(true)
    expect(isRetryable(httpError(404))).toBe(false)
    expect(isRetryable(new Error('boom'))).toBe(false)
  })

  it('retries a timeout, then applies with the attempt', async () => {
    const read = vi.fn<(attempt: number) => Promise<string>>()
      .mockRejectedValueOnce(httpError())
      .mockResolvedValueOnce('ok')
    const apply = vi.fn()
    const onFirstFailure = vi.fn()
    const done = readWithRetry(read, apply, onFirstFailure, () => false)
    await vi.runAllTimersAsync()
    await done
    expect(onFirstFailure).toHaveBeenCalledTimes(1)
    expect(read.mock.calls.map(([attempt]) => attempt)).toEqual([0, 1])
    expect(apply).toHaveBeenCalledWith('ok', 1)
  })

  it('does not retry a 4xx', async () => {
    const read = vi.fn<(attempt: number) => Promise<string>>().mockRejectedValue(httpError(401))
    const onFirstFailure = vi.fn()
    await readWithRetry(read, vi.fn(), onFirstFailure, () => false)
    expect(read).toHaveBeenCalledTimes(1)
    expect(onFirstFailure).toHaveBeenCalledTimes(1)
  })
})

describe('unconfirmed settings', () => {
  const server: UserSettings = { crossfadeDurationMs: 1000, hud: { enabledFreqBands: [true, false] } }

  it('lays unconfirmed edits over the server settings, merging hud', () => {
    const merged = withUnconfirmedSettings(server, { crossfadeDurationMs: 2000, hud: { enabledFreqBands: [false, true] } })
    expect(merged.crossfadeDurationMs).toBe(2000)
    expect(merged.hud?.enabledFreqBands).toEqual([false, true])
  })

  it('returns the server settings when nothing is unconfirmed', () => {
    expect(withUnconfirmedSettings(server, {})).toEqual(server)
  })

  it('drops what a PATCH confirmed and keeps what was edited since', () => {
    const bands = [false, true]
    expect(dropConfirmedSettings({ crossfadeDurationMs: 2000, hud: { enabledFreqBands: bands } }, { crossfadeDurationMs: 2000, hud: { enabledFreqBands: bands } })).toEqual({})
    expect(dropConfirmedSettings({ crossfadeDurationMs: 3000 }, { crossfadeDurationMs: 2000 })).toEqual({ crossfadeDurationMs: 3000 })
  })
})

describe('isPermanentRejection', () => {
  it('counts only validation answers as permanent', () => {
    ;[400, 403, 413, 422].forEach(status => expect(isPermanentRejection(httpError(status))).toBe(true))
    ;[401, 408, 429, 500, 503].forEach(status => expect(isPermanentRejection(httpError(status))).toBe(false))
    expect(isPermanentRejection(httpError())).toBe(false)
    expect(isPermanentRejection(new Error('boom'))).toBe(false)
  })
})
