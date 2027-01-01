import { describe, expect, it } from 'vitest'

import { parseTourPlace, RESUME_WINDOW_MS, TOUR_RESUME_KEY, type TourPlace, TourResumeStore } from './tourResume'

const makeStorage = (): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & { values: Map<string, string> } => {
  const values = new Map<string, string>()
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) }, removeItem: (key) => { values.delete(key) } }
}

const NOW = 1_000_000
const place = (changes: Partial<TourPlace> = {}): TourPlace => ({ step: 'orbit', isFirstTour: true, keptAt: NOW, config: { user: { sway: 1 } }, hasLogo: false, ...changes })

describe('parseTourPlace', () => {
  it('reads what was kept', () => {
    expect(parseTourPlace(JSON.stringify(place()), NOW + 5000)).toEqual(place())
  })

  it('is null for anything else', () => {
    expect(parseTourPlace(null, NOW)).toBeNull()
    expect(parseTourPlace('not json', NOW)).toBeNull()
    expect(parseTourPlace('[]', NOW)).toBeNull()
    expect(parseTourPlace(JSON.stringify({ ...place(), step: 3 }), NOW)).toBeNull()
    expect(parseTourPlace(JSON.stringify({ ...place(), config: [] }), NOW)).toBeNull()
    expect(parseTourPlace(JSON.stringify({ ...place(), keptAt: 'now' }), NOW)).toBeNull()
  })

  it('is null once it was kept too long ago, or by a clock that is ahead', () => {
    expect(parseTourPlace(JSON.stringify(place()), NOW + RESUME_WINDOW_MS - 1)).not.toBeNull()
    expect(parseTourPlace(JSON.stringify(place()), NOW + RESUME_WINDOW_MS)).toBeNull()
    expect(parseTourPlace(JSON.stringify(place()), NOW - 1)).toBeNull()
  })

  it('takes a first tour, and a logo of the tour\'s own, only when it says so', () => {
    expect(parseTourPlace(JSON.stringify({ ...place(), isFirstTour: 'yes' }), NOW)?.isFirstTour).toBe(false)
    expect(parseTourPlace(JSON.stringify(place({ hasLogo: true })), NOW)?.hasLogo).toBe(true)
    const { hasLogo: _, ...older } = place()
    expect(parseTourPlace(JSON.stringify(older), NOW)?.hasLogo).toBe(false)
  })
})

describe('TourResumeStore', () => {
  it('keeps one place, with when it was kept, until it is cleared', () => {
    const storage = makeStorage()
    const store = new TourResumeStore(storage, () => NOW)
    expect(store.read()).toBeNull()
    store.write({ step: 'fractal', isFirstTour: false, config: {}, hasLogo: true })
    store.write({ step: 'orbit', isFirstTour: true, config: { user: { sway: 1 } }, hasLogo: false })
    expect(store.read()).toEqual(place())
    expect([...storage.values.keys()]).toEqual([TOUR_RESUME_KEY])
    store.clear()
    expect(store.read()).toBeNull()
    expect(storage.values.size).toBe(0)
  })

  it('gives the place the page started on once, and not after a clear', () => {
    const store = new TourResumeStore(makeStorage(), () => NOW)
    expect(store.takeBooted()).toBeNull()
    store.markBooted(place())
    expect(store.takeBooted()).toEqual({ place: place(), logo: null })
    expect(store.takeBooted()).toBeNull()
    const logo = { url: 'blob:logo', image: new Blob(['logo']) }
    store.markBooted(place({ hasLogo: true }), logo)
    expect(store.takeBooted()).toEqual({ place: place({ hasLogo: true }), logo })
    store.markBooted(place())
    store.clear()
    expect(store.takeBooted()).toBeNull()
  })

  it('keeps nothing where storage is blocked or throws', () => {
    const blocked = new TourResumeStore(null)
    blocked.write({ step: 'orbit', isFirstTour: true, config: {}, hasLogo: false })
    expect(blocked.read()).toBeNull()
    const throws = (): never => { throw new Error('blocked') }
    const broken = new TourResumeStore({ getItem: throws, setItem: throws, removeItem: throws })
    expect(() => broken.write({ step: 'orbit', isFirstTour: true, config: {}, hasLogo: false })).not.toThrow()
    expect(broken.read()).toBeNull()
    expect(() => broken.clear()).not.toThrow()
  })
})
