import { describe, expect, it } from 'vitest'

import { CAPTURE_GAP_MS, countExpired, ECHO_COUNT, echoAlpha, HISTORY_CAP, HISTORY_MAX_MS, isCaptureDue, pickEchoes, smearDrop, trailLengthMs } from './trail-history'

/** Pictures taken every `everyMs` up to `now`, oldest first. */
const takenEvery = (everyMs: number, now: number, sinceMs = HISTORY_MAX_MS): number[] => {
  const times: number[] = []
  for (let at = now - sinceMs; at <= now; at += everyMs) times.push(at)
  return times
}

describe('trailLengthMs', () => {
  it('takes any Length from 0.3 to 2 s as it is', () => {
    expect([0.3, 1, 2].map(trailLengthMs)).toEqual([300, 1000, 2000])
  })

  it('clamps a preset\'s Length that is out of range', () => {
    expect([0, -4, 0.1, 9, Number.NaN].map(trailLengthMs)).toEqual([300, 300, 300, 2000, 1000])
  })
})

describe('the history', () => {
  it('takes the first picture, then one per mask at most often enough to stay under its cap', () => {
    expect(isCaptureDue(null, 0)).toBe(true)
    expect(isCaptureDue(1000, 1010)).toBe(false)
    expect(isCaptureDue(1000, 1000 + CAPTURE_GAP_MS)).toBe(true)
    // A model at 30 masks a second keeps every one.
    expect(isCaptureDue(1000, 1000 + 1000 / 30 - 0.5)).toBe(true)
  })

  it('lets go of pictures older than its 2 s, keeping the one the last echo may still show', () => {
    const now = 10_000
    expect(countExpired([now - 2500, now - 2200, now - 1900, now - 100], now)).toBe(1)
    expect(countExpired([now - 1900, now - 100], now)).toBe(0)
    expect(countExpired([now - 2500], now)).toBe(0)
    expect(countExpired([], now)).toBe(0)
  })

  it('lets go of every picture that is well past its 2 s, so none comes back as a ghost', () => {
    const now = 20_000
    expect(countExpired([now - 10_100, now - 10_000], now)).toBe(2)
    expect(countExpired([now - 10_000, now], now)).toBe(1)
  })

  it('never holds more than its cap of pictures, however fast the masks come', () => {
    let times: number[] = []
    for (let now = 0; now < 10_000; now += 4) {
      if (isCaptureDue(times[times.length - 1] ?? null, now)) times.push(now)
      times = times.slice(countExpired(times, now))
      expect(times.length).toBeLessThanOrEqual(HISTORY_CAP)
    }
  })
})

describe('pickEchoes', () => {
  it('shows six pictures, each a sixth of Length further back', () => {
    const now = 5000
    const times = takenEvery(50, now)
    const picks = pickEchoes(times, now, 1200)
    expect(picks).toHaveLength(ECHO_COUNT)
    expect(picks.map((index) => now - times[index ?? -1]!)).toEqual([200, 400, 600, 800, 1000, 1200])
  })

  it('reaches as far back as Length says, from 0.3 to 2 s', () => {
    const now = 5000
    const times = takenEvery(25, now)
    const furthest = (lengthMs: number): number => now - times[pickEchoes(times, now, lengthMs)[ECHO_COUNT - 1] ?? -1]!
    expect(furthest(300)).toBe(300)
    expect(furthest(2000)).toBe(2000)
  })

  it('has fewer echoes until the history reaches back far enough', () => {
    const now = 5000
    const picks = pickEchoes(takenEvery(50, now, 500), now, 1200)
    expect(picks.slice(0, 2).every((index) => index !== null)).toBe(true)
    expect(picks.slice(2)).toEqual([null, null, null, null])
    expect(pickEchoes([], now, 1200)).toEqual(Array(ECHO_COUNT).fill(null))
  })

  it('does not draw one picture twice when masks come slowly', () => {
    const now = 5000
    const picks = pickEchoes(takenEvery(250, now), now, 300).filter((index) => index !== null)
    expect(new Set(picks).size).toBe(picks.length)
    expect(picks.length).toBeGreaterThan(0)
  })

  it('draws each echo fainter than the one before', () => {
    const alphas = Array.from({ length: ECHO_COUNT }, (_, echo) => echoAlpha(echo))
    alphas.forEach((alpha, echo) => {
      expect(alpha).toBeGreaterThan(0)
      expect(alpha).toBeLessThan(echo === 0 ? 1 : alphas[echo - 1]!)
    })
  })
})

describe('smearDrop', () => {
  /** How long a streak at full strength takes to go, stepped at this frame time. */
  const timeToFade = (lengthMs: number, frameMs: number): number => {
    let [strength, pendingMs, elapsed] = [255, 0, 0]
    while (strength > 0 && elapsed < 60_000) {
      const { levels, restMs } = smearDrop(pendingMs + frameMs, lengthMs)
      pendingMs = restMs
      strength -= levels
      elapsed += frameMs
    }
    return elapsed
  }

  it('fades a streak out over Length, at 0.3 s and at 2 s', () => {
    expect(timeToFade(300, 16)).toBeCloseTo(300, -2)
    expect(timeToFade(2000, 16)).toBeGreaterThanOrEqual(2000)
    expect(timeToFade(2000, 16)).toBeLessThan(2050)
  })

  it('takes the same time at 30 and at 240 frames a second', () => {
    expect(Math.abs(timeToFade(1000, 1000 / 30) - timeToFade(1000, 1000 / 240))).toBeLessThan(40)
  })

  it('carries what is left of a step to the next frame', () => {
    expect(smearDrop(1, 2000)).toEqual({ levels: 0, restMs: 1 })
    const { levels, restMs } = smearDrop(20, 2550)
    expect(levels).toBe(2)
    expect(restMs).toBeCloseTo(0)
  })

  it('takes everything after a long gap, and owes nothing more', () => {
    expect(smearDrop(60_000, 1000)).toEqual({ levels: 255, restMs: 0 })
  })
})
