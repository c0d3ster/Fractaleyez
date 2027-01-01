import { describe, expect, it } from 'vitest'

import { configDefaults, PeopleConfigSection, PeopleTrail } from '../../config/configDefaults'
import type { RegionsState } from '../../visualization/person-mask'
import { FOLLOW_KEYS, FollowKey, followChipText, followClick, followDimmed, OUTLINE_KEYS, OutlineKey, outlineChipText, outlineClick, outlineOwners, peopleDimmed, peopleNotice, pulsingOutlines, showsPeopleTab, trailChipText, trailClick, usesPeopleEffect } from './peopleEffects'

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

describe('the outline effect a shared control answers to', () => {
  const withOn = (...on: OutlineKey[]): PeopleConfigSection => {
    const people = structuredClone(configDefaults.people)
    on.forEach((key) => {
      people[key].value = true
    })
    return people
  }

  it('is none while none is on, which leaves the control open', () => {
    expect(outlineOwners(withOn())).toEqual({ direction: null, reach: null })
  })

  it('is a free one when there is one, so what it shares stays usable', () => {
    expect(outlineOwners(withOn('contours', 'glow'))).toEqual({ direction: 'contours', reach: 'glow' })
    expect(outlineOwners(withOn('glow'))).toEqual({ direction: null, reach: 'glow' })
  })

  it('is a premium one when only those read it', () => {
    expect(outlineOwners(withOn('shockwave', 'disperse'))).toEqual({ direction: 'shockwave', reach: 'shockwave' })
    expect(outlineOwners(withOn('disperse'))).toEqual({ direction: null, reach: 'disperse' })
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

describe('the Outline chips', () => {
  const withOutlines = (...on: OutlineKey[]): PeopleConfigSection => {
    const people = structuredClone(configDefaults.people)
    on.forEach((key) => {
      people[key].value = true
    })
    return people
  }
  const free = peopleNotice(state({ phase: 'on' }), true, true)
  const blocked = peopleNotice(state(), false, true)
  const retryable = peopleNotice(state({ phase: 'failed', message: 'The people model did not download', canRetry: true }), true, true)

  it('are Contours, Shockwave, Glow and Disperse, all off by default', () => {
    expect(OUTLINE_KEYS).toEqual(['contours', 'shockwave', 'glow', 'disperse'])
    expect(OUTLINE_KEYS.map((key) => configDefaults.people[key].value)).toEqual([false, false, false, false])
    expect(configDefaults.people.contoursDirection.value).toBe('out')
  })

  it('count as a people effect, each alone, so the tab shows for a look that has one with the flag off', () => {
    OUTLINE_KEYS.forEach((key) => {
      expect(usesPeopleEffect(withOutlines(key))).toBe(true)
      expect(showsPeopleTab({ flagOn: false, current: withOutlines(key), loaded: withOutlines() })).toBe(true)
    })
    expect(showsPeopleTab({ flagOn: false, current: withOutlines(), loaded: withOutlines('glow') })).toBe(true)
  })

  it('flash on a beat while they are on, like the beat-driven chips in Effects', () => {
    expect(pulsingOutlines(withOutlines(), free)).toEqual([])
    expect(pulsingOutlines(withOutlines('glow'), free)).toEqual(['glow'])
    expect(pulsingOutlines(withOutlines('shockwave', 'contours', 'glow'), free)).toEqual(['contours', 'shockwave', 'glow'])
    expect(pulsingOutlines(withOutlines('disperse', 'glow'), free)).toEqual(['glow', 'disperse'])
  })

  it('do not flash where the effects cannot show', () => {
    expect(pulsingOutlines(withOutlines('contours', 'glow'), blocked)).toEqual([])
  })

  it('switch on and off with a click, each on its own', () => {
    expect(outlineClick(false, free)).toBe('toggle')
    expect(outlineClick(true, free)).toBe('toggle')
  })

  it('cannot be switched on where the model cannot run, but one that is on can still be switched off', () => {
    expect(outlineClick(false, blocked)).toBe('none')
    expect(outlineClick(true, blocked)).toBe('toggle')
  })

  it('still switch off after a failure that another try may fix, and try the model again when switched on', () => {
    expect(outlineClick(true, retryable)).toBe('toggle')
    expect(outlineClick(false, retryable)).toBe('retry')
  })

  it('show the download on a chip that is on, and only there', () => {
    const downloading = state({ phase: 'downloading', percent: 40 })
    expect(outlineChipText('Glow', true, downloading)).toBe('Glow · 40%')
    expect(outlineChipText('Glow', false, downloading)).toBe('Glow')
    expect(outlineChipText('Glow', true, state({ phase: 'starting' }))).toBe('Glow …')
    expect(outlineChipText('Glow', true, state({ phase: 'on' }))).toBe('Glow')
  })
})

describe('peopleDimmed', () => {
  const free = { isBlocked: false }
  const people = (change: (target: PeopleConfigSection) => void = () => undefined): PeopleConfigSection => {
    const made = structuredClone(configDefaults.people)
    change(made)
    return made
  }

  it('dims everything with nothing on', () => {
    expect(peopleDimmed(people(), free)).toEqual({ length: true, direction: true, reach: true })
  })

  it('lights Length for a trail only', () => {
    expect(peopleDimmed(people((section) => { section.trail.value = 'smear' }), free)).toEqual({ length: false, direction: true, reach: true })
  })

  it('lights the Out / In switch for Contours and Shockwave, and Reach for any outline effect', () => {
    expect(peopleDimmed(people((section) => { section.contours.value = true }), free)).toEqual({ length: true, direction: false, reach: false })
    expect(peopleDimmed(people((section) => { section.glow.value = true }), free)).toEqual({ length: true, direction: true, reach: false })
    expect(peopleDimmed(people((section) => { section.shockwave.value = true }), free)).toEqual({ length: true, direction: false, reach: false })
  })

  it('dims them all where the effects cannot show', () => {
    const all = people((section) => {
      section.trail.value = 'color'
      section.contours.value = true
    })
    expect(peopleDimmed(all, { isBlocked: true })).toEqual({ length: true, direction: true, reach: true })
  })
})

describe('the Follow chips', () => {
  const withFollow = (...on: FollowKey[]): PeopleConfigSection => {
    const people = structuredClone(configDefaults.people)
    on.forEach((key) => {
      people[key].value = true
    })
    return people
  }
  const free = peopleNotice(state({ phase: 'on' }), true, true)
  const blocked = peopleNotice(state(), false, true)
  const retryable = peopleNotice(state({ phase: 'failed', message: 'The people model did not download', canRetry: true }), true, true)

  it('are Third eye, Tunnel and Lean, all off by default', () => {
    expect(FOLLOW_KEYS).toEqual(['thirdEye', 'tunnel', 'lean'])
    expect(FOLLOW_KEYS.map((key) => configDefaults.people[key].name)).toEqual(['Third eye', 'Tunnel', 'Lean'])
    expect(FOLLOW_KEYS.map((key) => configDefaults.people[key].value)).toEqual([false, false, false])
  })

  it('count as a people effect, each alone, so the tab shows for a look that has one with the flag off', () => {
    FOLLOW_KEYS.forEach((key) => {
      expect(usesPeopleEffect(withFollow(key))).toBe(true)
      expect(showsPeopleTab({ flagOn: false, current: withFollow(key), loaded: withFollow() })).toBe(true)
    })
    expect(showsPeopleTab({ flagOn: false, current: withFollow(), loaded: withFollow('lean') })).toBe(true)
    expect(showsPeopleTab({ flagOn: false, current: withFollow(), loaded: withFollow() })).toBe(false)
  })

  it('do not flash on a beat: they follow the person, not the music', () => {
    expect(pulsingOutlines(withFollow('tunnel', 'lean'), free)).toEqual([])
  })

  it('switch like the outline chips: on and off with a click, not on where the model cannot run, and a retry after a failure', () => {
    expect(followClick(false, free)).toBe('toggle')
    expect(followClick(true, free)).toBe('toggle')
    expect(followClick(false, blocked)).toBe('none')
    expect(followClick(true, blocked)).toBe('toggle')
    expect(followClick(true, retryable)).toBe(outlineClick(true, retryable))
  })

  it('show the download on a chip that is on, and only there', () => {
    const downloading = state({ phase: 'downloading', percent: 40 })
    expect(followChipText('Tunnel', true, downloading)).toBe('Tunnel · 40%')
    expect(followChipText('Lean', false, downloading)).toBe('Lean')
    expect(followChipText('Lean', true, state({ phase: 'on' }))).toBe('Lean')
  })

  it('dim Tunnel only when Orbit and Fractal are both off', () => {
    expect(followDimmed({ logo: true, orbit: true, fractal: false }, free).tunnel).toBe(false)
    expect(followDimmed({ logo: true, orbit: false, fractal: true }, free).tunnel).toBe(false)
    expect(followDimmed({ logo: true, orbit: false, fractal: false }, free).tunnel).toBe(true)
  })

  it('dim Lean only when Orbit and Fractal are both off', () => {
    expect(followDimmed({ logo: true, orbit: true, fractal: true }, free).lean).toBe(false)
    expect(followDimmed({ logo: true, orbit: true, fractal: false }, free).lean).toBe(false)
    expect(followDimmed({ logo: true, orbit: false, fractal: true }, free).lean).toBe(false)
    expect(followDimmed({ logo: true, orbit: false, fractal: false }, free).lean).toBe(true)
  })

  it('dim Third eye when the Logo layer is off, whatever else is on', () => {
    expect(followDimmed({ logo: true, orbit: false, fractal: false }, free).thirdEye).toBe(false)
    expect(followDimmed({ logo: false, orbit: true, fractal: true }, free).thirdEye).toBe(true)
  })

  it('still switch Third eye on with the Logo layer off: the chip is dimmed, not disabled', () => {
    expect(followDimmed({ logo: false, orbit: true, fractal: true }, free).thirdEye).toBe(true)
    expect(followClick(false, free)).toBe('toggle')
  })

  it('dim them all where the effects cannot show', () => {
    expect(followDimmed({ logo: true, orbit: true, fractal: true }, blocked)).toEqual({ thirdEye: true, tunnel: true, lean: true })
  })
})
