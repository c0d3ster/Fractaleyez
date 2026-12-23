import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { configDefaults } from '../config/configDefaults'
import { AUTO_CLIMB_AFTER_MS, AUTO_HINT_HOLD_MS, AUTO_RETRY_BASE_MS, AUTO_SLOW_FOR_MS, AUTO_STEP_SETTLE_MS, QualityTier } from '../config/quality.config'
import type { MaskReading } from './person-mask/model-rate'
import { QualityController } from './quality-controller'

const FAST_MS = 1000 / 60
const SLOW_MS = 40
const HINT_KEY = 'autoQualityTier'

let storage = new Map<string, string>()

beforeEach(() => {
  storage = new Map()
  vi.useFakeTimers({ toFake: ['performance'] })
  vi.stubGlobal('window', {
    config: configDefaults,
    localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) },
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

type MaskRates = Record<QualityTier, number>
const everyTier = (rate: number): MaskRates => ({ saver: rate, balanced: rate, quality: rate, ultra: rate })

/** A controller on a fake model whose mask rate depends on the tier (null: no region in use), and every tier it has been on. */
const make = (rates: MaskRates | null) => {
  const controller = new QualityController()
  const tiers: QualityTier[] = []
  controller.subscribe((tier) => tiers.push(tier))
  // `isUnknown`: a region is in use, but its rate cannot be told just now.
  const model = { rates, isUnknown: false }
  controller.setMaskRateProvider((): MaskReading => (model.isUnknown ? 'unknown' : (model.rates?.[controller.getTier()] ?? null)))
  const run = (ms: number, frameMs = FAST_MS): QualityTier => {
    const until = performance.now() + ms
    while (performance.now() < until) {
      vi.advanceTimersByTime(frameMs)
      controller.recordFrame(frameMs, performance.now())
    }
    return controller.getTier()
  }
  return { controller, tiers, model, run }
}

describe('QualityController with a slow person mask', () => {
  it('drops one tier at a time and stops at Saver', () => {
    const { tiers, run } = make(everyTier(5))
    expect(run(AUTO_SLOW_FOR_MS - 1000)).toBe('quality')
    expect(run(2000)).toBe('balanced')
    expect(run(AUTO_STEP_SETTLE_MS + 1000)).toBe('balanced')
    run(120_000)
    expect(tiers).toEqual(['quality', 'balanced', 'saver'])
  })

  it.each([8, 10, 11.9])('leaves the tier alone at %d masks a second', (rate) => {
    const { tiers, run } = make(everyTier(rate))
    run(120_000)
    expect(tiers).toEqual(['quality'])
  })

  it('stays on a tier whose masks are in between, though the one above was too slow', () => {
    const { tiers, run } = make({ saver: 20, balanced: 10, quality: 6, ultra: 4 })
    run(300_000)
    expect(tiers).toEqual(['quality', 'balanced'])
  })

  it('tries the tier above ever more rarely when its masks are too slow', () => {
    const { tiers, run } = make({ saver: 25, balanced: 15, quality: 6, ultra: 4 })
    run(600_000)
    const tries = tiers.slice(2).filter((tier) => tier === 'quality').length
    expect(tries).toBeGreaterThan(1)
    // Without the doubling wait there would be one about every 20 s.
    expect(tries).toBeLessThanOrEqual(6)
    expect(tiers).not.toContain('saver')
  })

  it('keeps the wait between tries, and does not climb, while the rate cannot be told', () => {
    const { tiers, model, run } = make({ saver: 25, balanced: 15, quality: 6, ultra: 4 })
    run(AUTO_SLOW_FOR_MS + 1000)
    expect(tiers).toEqual(['quality', 'balanced'])
    // The camera hiccups. The wait is still on afterwards.
    model.isUnknown = true
    run(1000)
    model.isUnknown = false
    expect(run(AUTO_CLIMB_AFTER_MS + AUTO_STEP_SETTLE_MS)).toBe('balanced')
    // For longer than the wait.
    model.isUnknown = true
    run(120_000)
    expect(tiers).toEqual(['quality', 'balanced'])
    model.isUnknown = false
    // The try still waits for enough good masks.
    expect(run(AUTO_CLIMB_AFTER_MS - 1000)).toBe('balanced')
    expect(run(2000)).toBe('quality')
  })

  it('climbs from Saver only with enough masks for long enough', () => {
    storage.set(HINT_KEY, 'saver')
    const { model, run } = make(everyTier(10))
    expect(run(60_000)).toBe('saver')
    model.rates = everyTier(12)
    expect(run(AUTO_CLIMB_AFTER_MS - 1000)).toBe('saver')
    expect(run(2000)).toBe('balanced')
  })

  it('does not climb on fast masks alone while frames are slow', () => {
    storage.set(HINT_KEY, 'balanced')
    const { tiers, run } = make(everyTier(30))
    run(60_000, SLOW_MS)
    expect(tiers.slice(0, 2)).toEqual(['balanced', 'saver'])
    expect(tiers).not.toContain('quality')
  })

  it('never changes a tier the user picked', () => {
    const { controller, tiers, run } = make(everyTier(2))
    controller.setSetting('ultra')
    run(120_000)
    expect(tiers).toEqual(['quality', 'ultra'])
  })

  it('keeps the smooth time about frames', () => {
    const { controller, run } = make(everyTier(10))
    run(5000)
    expect(controller.getStatus().smooth.ms).toBeGreaterThan(4000)
  })

  it('says it was the masks', () => {
    const { controller, run } = make(everyTier(5))
    run(AUTO_SLOW_FOR_MS + 1000)
    expect(controller.getStatus().auto?.lastChange).toMatchObject({ from: 'quality', to: 'balanced', reason: 'masks 5.0/s' })
  })
})

describe('QualityController: the tier it starts on next time', () => {
  it('is not one the masks took it down to, nor one on the way back up', () => {
    const { tiers, model, run } = make(everyTier(5))
    run(20_000)
    model.rates = { saver: 20, balanced: 10, quality: 6, ultra: 4 }
    run(AUTO_HINT_HOLD_MS * 4)
    expect(tiers).toEqual(['quality', 'balanced', 'saver', 'balanced'])
    expect(storage.has(HINT_KEY)).toBe(false)
  })

  it('is still one that slow frames took it down to', () => {
    storage.set(HINT_KEY, 'balanced')
    const { run } = make(null)
    // Long enough for the wait between tries to pass the time a tier must hold.
    run(AUTO_HINT_HOLD_MS * 4, SLOW_MS)
    expect(storage.get(HINT_KEY)).toBe('saver')
  })
})

describe('QualityController with no region in use', () => {
  it('goes by the frame rate alone', () => {
    const withProvider = make(null)
    const without = make(null)
    without.controller.setMaskRateProvider(null)
    const both = [withProvider, without]
    both.forEach(({ run }) => {
      run(10_000, SLOW_MS)
      run(120_000)
    })
    expect(withProvider.tiers).toEqual(['quality', 'balanced', 'saver', 'balanced', 'quality', 'ultra'])
    expect(without.tiers).toEqual(withProvider.tiers)
  })

  it('climbs back on clean frames once regions are off, without the wait the masks had built up', () => {
    const { model, run } = make({ saver: 25, balanced: 15, quality: 6, ultra: 4 })
    run(200_000)
    // Up to the next failed try, after which the wait is several times the base.
    const runUntil = (tier: QualityTier): void => {
      for (let i = 0; i < 1000 && run(500) !== tier; i++);
    }
    runUntil('quality')
    runUntil('balanced')
    model.rates = null
    expect(run(AUTO_CLIMB_AFTER_MS + AUTO_STEP_SETTLE_MS + 1000)).toBe('quality')
    expect(AUTO_RETRY_BASE_MS).toBeGreaterThan(AUTO_CLIMB_AFTER_MS + AUTO_STEP_SETTLE_MS + 1000)
    expect(run(60_000)).toBe('ultra')
  })
})
