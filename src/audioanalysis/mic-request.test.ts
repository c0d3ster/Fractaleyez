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
    const requester = { request: vi.fn(() => true), start: vi.fn(() => true), standBy: vi.fn() }
    mic.setRequester(requester)
    expect(mic.request()).toBe(true)
    expect(requester.request).toHaveBeenCalledOnce()
    expect(requester.start).not.toHaveBeenCalled()
    mic.startIfWaiting()
    expect(requester.start).toHaveBeenCalledOnce()
    mic.standBy()
    expect(requester.standBy).toHaveBeenCalledOnce()
  })

  it('reports the answer to a request from the landing or the tour, and to no other', () => {
    const track = vi.fn()
    const mic = createMicRequest(track)
    const request = vi.fn(() => true)
    mic.setRequester({ request, start: () => true, standBy: () => undefined })
    mic.request('landing')
    expect(track).not.toHaveBeenCalled()
    expect(mic.setAnswer('dismissed')).toBe('denied')
    expect(mic.getOutcome()).toBe('denied')
    mic.request('tour')
    // Nothing new was asked, so the first one is still the one that is answered.
    request.mockReturnValue(false)
    mic.request('landing')
    mic.setAnswer('granted')
    // Asked by the sound hint, or opened again by itself.
    mic.setAnswer('granted')
    mic.startIfWaiting()
    mic.setAnswer('unavailable')
    expect(track.mock.calls.map(([event]) => event)).toEqual([
      { name: 'Microphone asked', source: 'landing', outcome: 'dismissed' },
      { name: 'Microphone asked', source: 'tour', outcome: 'granted' },
    ])
  })
})
