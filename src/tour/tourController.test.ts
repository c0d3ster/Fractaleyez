import { describe, expect, it, vi } from 'vitest'

import type { LayerType } from '../config/configDefaults'
import type { AnalyticsEvent } from '../analytics'
import { TOUR_TAKEN_KEY, TourController } from './tourController'
import { type TourEvent, TourEvents } from './tourEvents'
import { TOUR_STEPS, type TourStepId } from './tourSteps'
import { TourUnlock } from './tourUnlock'

const makeStorage = (): Pick<Storage, 'getItem' | 'setItem'> & { values: Map<string, string> } => {
  const values = new Map<string, string>()
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) } }
}

const setup = (storage: Pick<Storage, 'getItem' | 'setItem'> | null = makeStorage()) => {
  const on = new Set<LayerType>()
  const unlock = new TourUnlock()
  const tracked: AnalyticsEvent[] = []
  const tour = new TourController({ storage, isLayerOn: (layer) => on.has(layer), unlock, track: (event) => tracked.push(event) })
  const stepId = (): TourStepId => tour.getSnapshot().step.id
  /** Goes to a step with Next. */
  const goTo = (id: TourStepId): void => {
    tour.restart()
    while (stepId() !== id) tour.next()
  }
  const isDoneAfter = (...events: TourEvent[]): boolean => {
    events.forEach(tour.handle)
    return tour.getSnapshot().isStepDone
  }
  return { tour, unlock, on, tracked, stepId, goTo, isDoneAfter }
}

describe('TourController', () => {
  it('is idle until it starts, at the first step', () => {
    const { tour } = setup()
    expect(tour.getSnapshot().status).toBe('idle')
    tour.next()
    expect(tour.getSnapshot()).toMatchObject({ status: 'idle', stepIndex: 0 })
    tour.restart()
    expect(tour.getSnapshot()).toMatchObject({ status: 'active', stepIndex: 0, beat: 0, isStepDone: false })
  })

  it('goes through every step in order with Next, closes, bows out, and is then done', () => {
    const { tour, stepId } = setup()
    tour.restart()
    const seen: TourStepId[] = []
    while (tour.getSnapshot().status === 'active') {
      if (!seen.includes(stepId())) seen.push(stepId())
      tour.next()
    }
    expect(seen).toEqual(['sound', 'fractal', 'orbit', 'logo', 'video', 'layers', 'effects', 'steering', 'setup', 'save'])
    expect(seen).toHaveLength(tour.stepCount)
    expect(tour.getSnapshot()).toMatchObject({ status: 'closing', stepIndex: 0, beat: 0, isStepDone: false })
    tour.next()
    tour.skip()
    expect(tour.getSnapshot().status).toBe('closing')
    tour.finishClosing()
    expect(tour.getSnapshot().status).toBe('bowOut')
    tour.finishBowOut()
    expect(tour.getSnapshot().status).toBe('done')
  })

  it('goes to the next step with Next whichever part is up, for parts that are done rather than read', () => {
    const { tour, goTo, stepId } = setup()
    ;[0, 1, 2].forEach((beat) => {
      goTo('fractal')
      tour.showPart(beat)
      expect(tour.getSnapshot().beat).toBe(beat)
      tour.next()
      expect(stepId()).toBe('orbit')
      expect(tour.getSnapshot().beat).toBe(0)
    })
  })

  it('shows only parts the step has, and only during a tour', () => {
    const { tour, goTo } = setup()
    tour.showPart(1)
    expect(tour.getSnapshot().beat).toBe(0)
    goTo('fractal')
    tour.showPart(3)
    tour.showPart(-1)
    expect(tour.getSnapshot().beat).toBe(0)
  })

  it('walks the lines that are only read before the next step', () => {
    const { tour, goTo } = setup()
    goTo('layers')
    expect(tour.getSnapshot().beat).toBe(0)
    tour.next()
    tour.next()
    expect(tour.getSnapshot()).toMatchObject({ beat: 2, step: { id: 'layers' } })
    tour.next()
    expect(tour.getSnapshot()).toMatchObject({ beat: 0, step: { id: 'effects' } })
  })

  it('ends on Skip with the parting line, which Got it takes away', () => {
    const { tour, goTo } = setup()
    goTo('orbit')
    tour.skip()
    expect(tour.getSnapshot().status).toBe('skipped')
    tour.next()
    expect(tour.getSnapshot().status).toBe('skipped')
    tour.dismiss()
    expect(tour.getSnapshot().status).toBe('idle')
  })

  it('can be turned down before it starts, which does not count as a tour', () => {
    const { tour } = setup()
    tour.skip()
    expect(tour.getSnapshot().status).toBe('skipped')
    tour.restart()
    expect(tour.getSnapshot().isFirstTour).toBe(true)
  })

  it('restarts at the first step from the middle, after a skip and after the end', () => {
    const { tour, goTo } = setup()
    goTo('layers')
    tour.next()
    tour.restart()
    expect(tour.getSnapshot()).toMatchObject({ status: 'active', stepIndex: 0, beat: 0, run: 2 })
    tour.skip()
    tour.restart()
    expect(tour.getSnapshot()).toMatchObject({ status: 'active', stepIndex: 0, run: 3 })
  })

  it('tells its subscribers of each change, and keeps the same snapshot without one', () => {
    const { tour } = setup()
    const listener = vi.fn()
    const stop = tour.subscribe(listener)
    tour.restart()
    expect(listener).toHaveBeenCalledTimes(1)
    const before = tour.getSnapshot()
    tour.handle({ type: 'layer', layer: 'orbit', on: true })
    tour.dismiss()
    expect(listener).toHaveBeenCalledTimes(1)
    expect(tour.getSnapshot()).toBe(before)
    stop()
    tour.next()
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('going on after a reload', () => {
  it('starts the step it was on over, as the same kind of tour, and reports nothing again', () => {
    const { tour, unlock, tracked, stepId } = setup()
    expect(tour.resume('orbit', true)).toBe(true)
    expect(tour.getSnapshot()).toMatchObject({ status: 'active', stepIndex: 2, beat: 0, isStepDone: false, run: 1, isFirstTour: true, isResumed: true })
    expect(unlock.isUnlocked()).toBe(true)
    expect(tracked).toEqual([])
    tour.next()
    expect(stepId()).toBe('logo')
    expect(tracked).toEqual([{ name: 'Tour step skipped', how: 'next', step: 'orbit', run: 'first' }, { name: 'Tour step reached', step: 'logo', run: 'first' }])
  })

  it('hears what the visitor does from there', () => {
    const { tour, on, isDoneAfter } = setup()
    tour.resume('orbit', false)
    on.add('orbit')
    expect(isDoneAfter({ type: 'pick', pick: 'knob' })).toBe(true)
  })

  it('reads how the microphone was answered on this page', () => {
    const tour = new TourController({ storage: null, isLayerOn: () => true, readMic: () => 'granted' })
    tour.resume('sound', true)
    expect(tour.getSnapshot().mic).toBe('granted')
  })

  it('is refused for a step the tour doesn\'t have, and on a page that has had a tour', () => {
    const { tour } = setup()
    expect(tour.resume('nowhere' as TourStepId, true)).toBe(false)
    expect(tour.getSnapshot().status).toBe('idle')
    tour.restart()
    expect(tour.resume('orbit', true)).toBe(false)
    tour.skip()
    tour.dismiss()
    expect(tour.resume('orbit', true)).toBe(false)
    expect(tour.getSnapshot().status).toBe('idle')
  })

  it('makes a tour started after it a replay from the first step', () => {
    const { tour, stepId } = setup()
    tour.resume('effects', true)
    tour.restart()
    expect(stepId()).toBe('sound')
    expect(tour.getSnapshot()).toMatchObject({ run: 2, isFirstTour: false, isResumed: false })
  })
})

describe('the bow out', () => {
  it('ends the save step once the look is saved, whether or not a sign-up asked for it', () => {
    [true, false].forEach((bowsOut) => {
      const { tour, goTo } = setup()
      goTo('save')
      tour.finishSave(bowsOut)
      expect(tour.getSnapshot()).toMatchObject({ status: 'closing', isSaved: true })
    })
  })

  it('knows when the look was not saved, also after a tour that was', () => {
    const { tour, goTo } = setup()
    goTo('save')
    tour.finishSave(false)
    tour.restart()
    goTo('save')
    tour.next()
    expect(tour.getSnapshot()).toMatchObject({ status: 'closing', isSaved: false })
  })

  it('starts the closing over when a sign-up from it saves the look, once', () => {
    const { tour, goTo } = setup()
    goTo('save')
    tour.next()
    tour.finishSave(true)
    expect(tour.getSnapshot()).toMatchObject({ status: 'closing', isSaved: true })
    const before = tour.getSnapshot()
    tour.finishSave(true)
    expect(tour.getSnapshot()).toBe(before)
  })

  it('plays without a tour on the page a sign-up came back to, and only for one', () => {
    const { tour } = setup()
    tour.finishSave(false)
    expect(tour.getSnapshot().status).toBe('idle')
    tour.finishSave(true)
    expect(tour.getSnapshot()).toMatchObject({ status: 'closing', run: 0 })
  })

  it('does not cut off a tour that is on another step, or the parting line', () => {
    const { tour, goTo, stepId } = setup()
    goTo('orbit')
    tour.finishSave(true)
    expect(tour.getSnapshot().status).toBe('active')
    expect(stepId()).toBe('orbit')
    tour.skip()
    tour.finishSave(true)
    expect(tour.getSnapshot().status).toBe('skipped')
  })

  it('says no second goodbye for a save that lands after the save step was left', () => {
    const { tour, goTo } = setup()
    goTo('save')
    tour.next()
    tour.finishClosing()
    tour.finishBowOut()
    tour.finishSave(true)
    expect(tour.getSnapshot().status).toBe('done')
    tour.restart()
    tour.skip()
    tour.dismiss()
    tour.finishSave(true)
    expect(tour.getSnapshot().status).toBe('idle')
  })

  it('gives way to a tour started again halfway, which its end then leaves alone', () => {
    const { tour, goTo } = setup()
    goTo('save')
    tour.next()
    tour.restart()
    tour.finishClosing()
    tour.finishBowOut()
    expect(tour.getSnapshot()).toMatchObject({ status: 'active', stepIndex: 0 })
  })
})

describe('what the visitor does', () => {
  it('is only listened to while a step is up', () => {
    const stop = vi.fn()
    const events = new TourEvents()
    const subscribe = vi.fn((listener: (event: TourEvent) => void) => {
      const end = events.subscribe(listener)
      return () => {
        stop()
        end()
      }
    })
    const tour = new TourController({ storage: null, isLayerOn: () => true, events: { subscribe } })
    expect(subscribe).not.toHaveBeenCalled()
    tour.restart()
    events.emit({ type: 'beat' })
    expect(tour.getSnapshot().isStepDone).toBe(true)
    while (tour.getSnapshot().status === 'active') tour.next()
    expect(subscribe).toHaveBeenCalledTimes(1)
    expect(stop).toHaveBeenCalledTimes(1)
    tour.restart()
    expect(subscribe).toHaveBeenCalledTimes(2)
    tour.skip()
    expect(stop).toHaveBeenCalledTimes(2)
  })
})

describe('the first tour', () => {
  it('is recorded as it starts, and no later one is the first', () => {
    const storage = makeStorage()
    const { tour } = setup(storage)
    tour.restart()
    expect(tour.getSnapshot().isFirstTour).toBe(true)
    expect(storage.values.has(TOUR_TAKEN_KEY)).toBe(true)
    tour.next()
    expect(tour.getSnapshot().isFirstTour).toBe(true)
    tour.restart()
    expect(tour.getSnapshot().isFirstTour).toBe(false)
    // After a reload.
    const { tour: reloaded } = setup(storage)
    reloaded.restart()
    expect(reloaded.getSnapshot().isFirstTour).toBe(false)
  })

  it('is only known for this page with storage blocked', () => {
    const blocked = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
    ;[null, blocked].forEach((storage) => {
      const { tour } = setup(storage)
      tour.restart()
      expect(tour.getSnapshot().isFirstTour).toBe(true)
      tour.restart()
      expect(tour.getSnapshot().isFirstTour).toBe(false)
    })
  })
})

describe('the premium options\' unlock', () => {
  it('lasts from the start of the tour through the save step', () => {
    const { tour, unlock, stepId } = setup()
    expect(unlock.isUnlocked()).toBe(false)
    tour.restart()
    while (stepId() !== 'save') {
      expect(unlock.isUnlocked()).toBe(true)
      tour.next()
    }
    expect(unlock.isUnlocked()).toBe(true)
    tour.next()
    expect(tour.getSnapshot().status).toBe('closing')
    expect(unlock.isUnlocked()).toBe(false)
  })

  it('ends on Skip tour, and never starts when the tour is turned down', () => {
    const { tour, unlock, goTo } = setup()
    goTo('orbit')
    tour.skip()
    expect(unlock.isUnlocked()).toBe(false)
    const declined = setup()
    declined.tour.skip()
    expect(declined.unlock.isUnlocked()).toBe(false)
  })

  it('comes with a replay too, on this page and after a reload, and ends with it', () => {
    const storage = makeStorage()
    const { tour, unlock } = setup(storage)
    tour.restart()
    tour.skip()
    tour.restart()
    expect(unlock.isUnlocked()).toBe(true)
    const reloaded = setup(storage)
    expect(reloaded.unlock.isUnlocked()).toBe(false)
    reloaded.tour.restart()
    expect(reloaded.tour.getSnapshot().isFirstTour).toBe(false)
    expect(reloaded.unlock.isUnlocked()).toBe(true)
    reloaded.tour.skip()
    expect(reloaded.unlock.isUnlocked()).toBe(false)
  })

  it('is already set when the tour\'s own subscribers hear of the start', () => {
    const { tour, unlock } = setup()
    const seen: boolean[] = []
    tour.subscribe(() => seen.push(unlock.isUnlocked()))
    tour.restart()
    tour.skip()
    expect(seen).toEqual([true, false])
  })
})

describe('what it reports', () => {
  it('the start, first run or replay, and each step reached', () => {
    const { tour, tracked } = setup()
    tour.restart()
    tour.restart()
    expect(tracked).toEqual([
      { name: 'Tour started', run: 'first' },
      { name: 'Tour step reached', step: 'sound', run: 'first' },
      { name: 'Tour started', run: 'replay' },
      { name: 'Tour step reached', step: 'sound', run: 'replay' },
    ])
  })

  it('a step completed once, as its task is done', () => {
    const { tour, tracked, goTo } = setup()
    goTo('steering')
    tracked.length = 0
    tour.handle({ type: 'steer', input: 'mouse' })
    tour.handle({ type: 'steer', input: 'keys' })
    tour.next()
    expect(tracked).toEqual([
      { name: 'Tour step completed', step: 'steering', run: 'first' },
      { name: 'Tour step reached', step: 'setup', run: 'first' },
    ])
  })

  it('Next as a skip with the task undone, as the end of a step without one, and as Not now on the save step', () => {
    const { tour, tracked, stepId } = setup()
    tour.restart()
    while (tour.getSnapshot().status === 'active') tour.next()
    expect(stepId()).toBe('sound')
    const left = tracked.flatMap((event) => {
      if (event.name === 'Tour step completed') return [`${event.step}: completed`]
      return event.name === 'Tour step skipped' ? [`${event.step}: ${event.how}`] : []
    })
    expect(left).toEqual([
      'sound: next', 'fractal: next', 'orbit: next', 'logo: next', 'video: next', 'layers: completed',
      'effects: next', 'steering: next', 'setup: completed', 'save: not now',
    ])
  })

  it('Skip tour with its step, or the welcome before the first, but not a guide that never came', () => {
    const { tour, tracked, goTo } = setup()
    tour.skip()
    tour.skip()
    expect(tracked).toEqual([{ name: 'Tour step skipped', step: 'welcome', how: 'skip tour' }])
    goTo('orbit')
    tracked.length = 0
    tour.skip()
    expect(tracked).toEqual([{ name: 'Tour step skipped', step: 'orbit', how: 'skip tour', run: 'first' }])
    tour.restart()
    tracked.length = 0
    tour.giveUp()
    expect(tour.getSnapshot().status).toBe('idle')
    expect(tracked).toEqual([])
  })

  it('the save step completed by a save, also on the page a sign-up came back to', () => {
    const { tour, tracked, goTo } = setup()
    goTo('save')
    tracked.length = 0
    tour.finishSave(true)
    tour.finishSave(true)
    expect(tracked).toEqual([{ name: 'Tour step completed', step: 'save', run: 'first' }])
    const reloaded = setup()
    reloaded.tour.finishSave(false)
    expect(reloaded.tracked).toEqual([])
    reloaded.tour.finishSave(true)
    expect(reloaded.tracked).toEqual([{ name: 'Tour step completed', step: 'save' }])
  })
})

describe('when a step is done', () => {
  it('sound: on the first beat, unless the microphone was refused', () => {
    const { tour, isDoneAfter } = setup()
    tour.restart()
    expect(isDoneAfter({ type: 'mic', outcome: 'granted' })).toBe(false)
    expect(isDoneAfter({ type: 'beat' })).toBe(true)
    // Allowed on an earlier visit: there is no answer to hear.
    const allowed = setup()
    allowed.tour.restart()
    expect(allowed.isDoneAfter({ type: 'beat' })).toBe(true)
    const denied = setup()
    denied.tour.restart()
    expect(denied.isDoneAfter({ type: 'mic', outcome: 'denied' }, { type: 'beat' })).toBe(false)
    expect(denied.tour.getSnapshot().mic).toBe('denied')
  })

  it.each([
    ['fractal', 'shape'],
    ['fractal', 'glide'],
    ['orbit', 'knob'],
    ['logo', 'logoType'],
    ['video', 'clip'],
  ] as const)('%s: with its layer on and a %s picked, in either order', (id, pick) => {
    const pickFirst = setup()
    pickFirst.goTo(id)
    expect(pickFirst.isDoneAfter({ type: 'pick', pick })).toBe(false)
    pickFirst.on.add(id)
    expect(pickFirst.isDoneAfter({ type: 'layer', layer: id, on: true })).toBe(true)

    const layerFirst = setup()
    layerFirst.goTo(id)
    layerFirst.on.add(id)
    expect(layerFirst.isDoneAfter({ type: 'layer', layer: id, on: true })).toBe(false)
    expect(layerFirst.isDoneAfter({ type: 'pick', pick })).toBe(true)
  })

  it('video: with the camera only once it is open', () => {
    const { tour, on, goTo, isDoneAfter } = setup()
    on.add('video')
    goTo('video')
    expect(isDoneAfter({ type: 'camera', isLive: false }, { type: 'pick', pick: 'camera' })).toBe(false)
    // Blocked: the clips are back, and one of them still counts.
    expect(isDoneAfter({ type: 'camera', isLive: false })).toBe(false)
    expect(isDoneAfter({ type: 'camera', isLive: true })).toBe(true)
    goTo('video')
    expect(isDoneAfter({ type: 'pick', pick: 'camera' }, { type: 'pick', pick: 'clip' })).toBe(true)
    // The clip took the camera's place.
    expect([...tour.getSnapshot().progress.picks]).toEqual(['clip'])
  })

  it('video: an open camera nobody chose is not a pick', () => {
    const { on, goTo, isDoneAfter } = setup()
    on.add('video')
    goTo('video')
    expect(isDoneAfter({ type: 'camera', isLive: true })).toBe(false)
  })

  it('shows what was picked during the step, also once it is done', () => {
    const { tour, on, goTo } = setup()
    on.add('fractal')
    goTo('fractal')
    tour.handle({ type: 'pick', pick: 'shape' })
    const { progress } = tour.getSnapshot()
    expect([...progress.picks]).toEqual(['shape'])
    tour.handle({ type: 'pick', pick: 'shape' })
    expect(tour.getSnapshot().progress).toBe(progress)
    tour.handle({ type: 'pick', pick: 'glide' })
    expect(tour.getSnapshot()).toMatchObject({ isStepDone: true, stepIndex: 1 })
    expect([...tour.getSnapshot().progress.picks]).toEqual(['shape', 'glide'])
    tour.next()
    expect(tour.getSnapshot().progress.picks.size).toBe(0)
  })

  it('knows a microphone that was answered before the tour', () => {
    const tour = new TourController({ storage: null, isLayerOn: () => true, readMic: () => 'granted' })
    tour.restart()
    expect(tour.getSnapshot().mic).toBe('granted')
  })

  it('a Type alone is not the pick a layer step waits for', () => {
    const { on, goTo, isDoneAfter } = setup()
    on.add('fractal')
    goTo('fractal')
    expect(isDoneAfter({ type: 'pick', pick: 'fractalType' })).toBe(false)
  })

  it('effects: with two different ones switched on and a palette picked', () => {
    const { goTo, isDoneAfter } = setup()
    goTo('effects')
    expect(isDoneAfter({ type: 'effect', effect: 'glow', on: true }, { type: 'effect', effect: 'glow', on: false }, { type: 'effect', effect: 'glow', on: true })).toBe(false)
    expect(isDoneAfter({ type: 'pick', pick: 'palette' })).toBe(false)
    expect(isDoneAfter({ type: 'effect', effect: 'cyclone', on: false })).toBe(false)
    expect(isDoneAfter({ type: 'effect', effect: 'cyclone', on: true })).toBe(true)
  })

  it('effects: a palette picked first counts too', () => {
    const { goTo, isDoneAfter } = setup()
    goTo('effects')
    expect(isDoneAfter({ type: 'pick', pick: 'palette' }, { type: 'effect', effect: 'glow', on: true })).toBe(false)
    expect(isDoneAfter({ type: 'effect', effect: 'kaleidoscope', on: true })).toBe(true)
  })

  it('effects: says which was switched last, on or off, until a palette is picked, also once it is done', () => {
    const { tour, goTo } = setup()
    goTo('effects')
    tour.handle({ type: 'effect', effect: 'glow', on: true })
    const readLast = (): { effect: string } | null => tour.getSnapshot().progress.lastEffect
    const first = readLast()
    expect(first).toEqual({ effect: 'glow' })
    tour.handle({ type: 'effect', effect: 'glow', on: false })
    expect(readLast()).toEqual({ effect: 'glow' })
    expect(readLast()).not.toBe(first)
    tour.handle({ type: 'pick', pick: 'palette' })
    expect(readLast()).toBeNull()
    tour.handle({ type: 'effect', effect: 'cyclone', on: true })
    expect(tour.getSnapshot().isStepDone).toBe(true)
    tour.handle({ type: 'effect', effect: 'shockwave', on: true })
    expect(readLast()).toEqual({ effect: 'shockwave' })
    expect(tour.getSnapshot().isStepDone).toBe(true)
    tour.next()
    expect(readLast()).toBeNull()
    expect(tour.getSnapshot().isStepDone).toBe(false)
  })

  it.each(['mouse', 'keys', 'touch', 'wheel', 'pad'] as const)('steering: on the first input (%s)', (input) => {
    const { tour, goTo, isDoneAfter } = setup()
    goTo('steering')
    expect(tour.getSnapshot().isStepDone).toBe(false)
    expect(isDoneAfter({ type: 'steer', input })).toBe(true)
  })

  it('counts only what happens during the step', () => {
    const { tour, on, goTo, isDoneAfter } = setup()
    on.add('fractal').add('orbit')
    goTo('fractal')
    isDoneAfter({ type: 'pick', pick: 'knob' })
    tour.next()
    expect(tour.getSnapshot()).toMatchObject({ step: { id: 'orbit' }, isStepDone: false })
    expect(isDoneAfter({ type: 'layer', layer: 'orbit', on: true })).toBe(false)
  })

  it('the rest only end with Next', () => {
    expect(TOUR_STEPS.filter(({ isDone }) => !isDone).map(({ id }) => id)).toEqual(['layers', 'setup', 'save'])
  })

  it('moves on by itself only from the sound and the steering, and has Next all along but on the steering', () => {
    expect(TOUR_STEPS.filter(({ movesOnAfterMs }) => movesOnAfterMs !== undefined).map(({ id }) => id)).toEqual(['sound', 'steering'])
    expect(TOUR_STEPS.filter(({ waitsForTask }) => waitsForTask).map(({ id }) => id)).toEqual(['steering'])
  })
})
