import { describe, expect, it } from 'vitest'

import { configDefaults, PeopleConfigSection, PeopleTrail } from '../../config/configDefaults'
import type { RegionsState } from '../../visualization/person-mask'
import { peopleNotice, showsPeopleTab, trailChipText, trailClick, usesPeopleEffect } from './peopleEffects'

const withTrail = (trail: PeopleTrail): PeopleConfigSection => ({ ...configDefaults.people, trail: { ...configDefaults.people.trail, value: trail } })
const state = (changes: Partial<RegionsState> = {}): RegionsState => ({ phase: 'off', percent: 0, message: null, usesCamera: false, ...changes })

describe('the People tab', () => {
  it('shows with the flag on, whatever the look', () => {
    expect(showsPeopleTab({ flagOn: true, current: withTrail('off'), loaded: withTrail('off') })).toBe(true)
  })

  it('shows with the flag off only for a look that uses an effect', () => {
    expect(showsPeopleTab({ flagOn: false, current: withTrail('off'), loaded: withTrail('off') })).toBe(false)
    expect(showsPeopleTab({ flagOn: false, current: withTrail('smear'), loaded: withTrail('smear') })).toBe(true)
  })

  it('stays when the preset\'s only effect is switched off, so the controls do not go from under the pointer', () => {
    expect(showsPeopleTab({ flagOn: false, current: withTrail('off'), loaded: withTrail('echoes') })).toBe(true)
  })

  it('has everything off by default', () => {
    expect(usesPeopleEffect(configDefaults.people)).toBe(false)
  })
})

describe('peopleNotice', () => {
  it('says nothing while the effects run', () => {
    expect(peopleNotice(state({ phase: 'on' }), true, true)).toEqual({ isBlocked: false, canRetry: false, text: null })
    expect(peopleNotice(state({ phase: 'downloading', percent: 40 }), true, true).isBlocked).toBe(false)
  })

  it('blocks the controls and gives the reason where the model cannot run', () => {
    const notice = peopleNotice(state(), false, true)
    expect(notice.isBlocked).toBe(true)
    expect(notice.text).toContain('cannot run the people model')
  })

  it('blocks them with the model\'s own reason when it failed for good', () => {
    const notice = peopleNotice(state({ phase: 'failed', message: 'The people model is not set up on this site' }), true, true)
    expect(notice).toEqual({ isBlocked: true, canRetry: false, text: 'The people model is not set up on this site, so the people effects are off' })
  })

  it('offers another try after a failure that one may fix', () => {
    const notice = peopleNotice(state({ phase: 'failed', message: 'The people model did not download', canRetry: true }), true, true)
    expect(notice.isBlocked).toBe(false)
    expect(notice.canRetry).toBe(true)
    expect(notice.text).toContain('Click the effect to try again')
  })

  it('lets the trail that is on open a failed camera again, with the chips not greyed out', () => {
    const notice = peopleNotice(state({ phase: 'failed', message: 'Camera access was blocked', isCameraFailure: true }), true, true)
    expect(notice).toMatchObject({ isBlocked: false, canRetry: false, isCameraDown: true })
    expect(notice.text).toContain('Click the effect to try again')
    expect(trailClick('echoes', 'echoes', notice)).toBe('retry')
    expect(trailClick('smear', 'echoes', notice)).toBe('pick')
    expect(trailClick('off', 'echoes', notice)).toBe('pick')
  })

  it('says why nothing shows with Video off', () => {
    expect(peopleNotice(state(), true, false)).toMatchObject({ isBlocked: false, text: expect.stringContaining('Video') })
  })
})

describe('trailChipText', () => {
  it('shows the download on the chip that was picked, and nowhere else', () => {
    const downloading = state({ phase: 'downloading', percent: 42 })
    expect(trailChipText('Color', true, false, downloading)).toBe('Color · 42%')
    expect(trailChipText('Smear', false, false, downloading)).toBe('Smear')
    // Off was not what started it (a region did).
    expect(trailChipText('Off', true, true, downloading)).toBe('Off')
  })

  it('marks the picked chip while the model starts, and is the plain name once it runs', () => {
    expect(trailChipText('Echoes', true, false, state({ phase: 'starting' }))).toBe('Echoes …')
    expect(trailChipText('Echoes', true, false, state({ phase: 'on' }))).toBe('Echoes')
  })
})

describe('trailClick', () => {
  const fine = peopleNotice(state({ phase: 'on' }), true, true)
  const blocked = peopleNotice(state(), false, true)
  const retryable = peopleNotice(state({ phase: 'failed', canRetry: true }), true, true)

  it('picks another trail, and does nothing on the one that is on', () => {
    expect(trailClick('smear', 'off', fine)).toBe('pick')
    expect(trailClick('smear', 'smear', fine)).toBe('none')
    expect(trailClick('off', 'smear', fine)).toBe('pick')
  })

  it('picks nothing while blocked, but Off still turns a preset\'s trail off', () => {
    expect(trailClick('echoes', 'off', blocked)).toBe('none')
    expect(trailClick('off', 'echoes', blocked)).toBe('pick')
  })

  it('tries the model again from the trail that is on', () => {
    expect(trailClick('color', 'color', retryable)).toBe('retry')
    expect(trailClick('smear', 'color', retryable)).toBe('pick')
  })
})
