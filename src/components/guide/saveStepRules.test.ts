import { describe, expect, it, vi } from 'vitest'

import { isRetry, oneAtATime } from './saveStepRules'

describe('isRetry', () => {
  it('keeps to the kept look after a try whose answer may be lost', () => {
    expect(isRetry({ status: 'failed', message: 'm' })).toBe(true)
    expect(isRetry({ status: 'nameTaken', message: 'm' })).toBe(true)
  })

  it('reads the live look again when nothing was tried, or the look itself was refused', () => {
    expect(isRetry(null)).toBe(false)
    expect(isRetry({ status: 'refused', message: 'm' })).toBe(false)
    expect(isRetry({ status: 'upgrade', message: 'm' })).toBe(false)
  })
})

describe('oneAtATime', () => {
  it('drops a second submit while the first is still keeping, and takes the next one after it', async () => {
    const busy = vi.fn()
    const gate = oneAtATime(busy)
    const run = vi.fn<() => Promise<void>>(async () => undefined)
    await Promise.all([gate(run), gate(run)])
    expect(run).toHaveBeenCalledTimes(1)
    expect(busy.mock.calls).toEqual([[true], [false]])
    await gate(run)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('opens again after one that failed', async () => {
    const gate = oneAtATime(() => undefined)
    await expect(gate(async () => { throw new Error('no') })).rejects.toThrow('no')
    const run = vi.fn<() => Promise<void>>(async () => undefined)
    await gate(run)
    expect(run).toHaveBeenCalled()
  })
})
