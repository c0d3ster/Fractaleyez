import { describe, expect, it } from 'vitest'

import { soundOffer } from './soundStep'

describe('soundOffer', () => {
  it('asks for the microphone, and lets a visitor who won\'t press it go on after a while', () => {
    expect(soundOffer({ mic: null, hasAsked: false, hasWaited: false })).toEqual({ ask: 'Allow mic' })
    expect(soundOffer({ mic: null, hasAsked: false, hasWaited: true })).toEqual({ ask: 'Allow mic', goOn: 'Continue without sound' })
  })

  it('listens once allowed, or while the prompt is up, and offers Next when no beat came', () => {
    ;([{ mic: 'granted', hasAsked: false }, { mic: null, hasAsked: true }] as const).forEach((state) => {
      expect(soundOffer({ ...state, hasWaited: false })).toEqual({})
      expect(soundOffer({ ...state, hasWaited: true })).toEqual({ goOn: 'Next' })
    })
  })

  it.each(['denied', 'unavailable'] as const)('%s: offers to try again or go on, at once', (mic) => {
    const offer = soundOffer({ mic, hasAsked: true, hasWaited: false })
    expect(offer).toMatchObject({ ask: 'Try again', goOn: 'Continue without sound' })
    expect(offer.line).toContain(mic === 'denied' ? 'I can\'t hear you yet' : 'find a microphone')
  })
})
