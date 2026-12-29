import { describe, expect, it, vi } from 'vitest'

import { createMicRequest } from './mic-request'

describe('createMicRequest', () => {
  it('does nothing until main.ts sets the requester', () => {
    const mic = createMicRequest()
    expect(mic.request()).toBe(false)
    expect(() => mic.startIfWaiting()).not.toThrow()
  })

  it('passes a click and a sign-in on in the same call', () => {
    const mic = createMicRequest()
    const requester = { request: vi.fn(() => true), start: vi.fn() }
    mic.setRequester(requester)
    expect(mic.request()).toBe(true)
    expect(requester.request).toHaveBeenCalledOnce()
    expect(requester.start).not.toHaveBeenCalled()
    mic.startIfWaiting()
    expect(requester.start).toHaveBeenCalledOnce()
  })
})
