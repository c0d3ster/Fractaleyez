import { describe, expect, it } from 'vitest'

import { peopleStatusText } from './peopleStatusText'

const state = { phase: 'off', percent: 0, message: null, usesCamera: false } as const

describe('peopleStatusText', () => {
  it('says nothing while no region is running', () => {
    expect([peopleStatusText(state), peopleStatusText({ ...state, phase: 'waiting' })]).toEqual([null, null])
  })

  it('says the camera is on whenever the mask uses it, during the download too', () => {
    expect(peopleStatusText({ ...state, phase: 'on', usesCamera: true })).toBe('Camera on')
    expect(peopleStatusText({ ...state, phase: 'downloading', percent: 40, usesCamera: true })).toBe('Camera on · Downloading the people model, 40%')
    expect(peopleStatusText({ ...state, phase: 'starting', usesCamera: true })).toBe('Camera on · Starting to find people')
  })

  it('says what went wrong', () => {
    expect(peopleStatusText({ ...state, phase: 'failed', message: 'Camera access was blocked' })).toBe('Camera access was blocked')
  })
})
