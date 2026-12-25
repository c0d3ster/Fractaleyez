import { describe, expect, it } from 'vitest'

import { ExposureWatch, MAX_SETTLE_MS } from './camera-exposure'

const video: HTMLVideoElement = Object.create(null)
const FRAME_MS = 16

/** When a camera whose brightness follows `level` counts as settled, in ms after its first frame. */
const settlesAt = (level: (ms: number) => number | null): number => {
  let now = 0
  const watch = new ExposureWatch(() => level(now))
  while (!watch.isSettled(video, now)) now += FRAME_MS
  return now
}

describe('ExposureWatch', () => {
  it('waits while the picture brightens, and stops soon after', () => {
    const at = settlesAt((ms) => 10 + Math.min(1, ms / 1200) * 110)
    expect(at).toBeGreaterThan(1150)
    expect(at).toBeLessThan(1600)
  })

  it('takes a camera that is bright from the start after a few samples', () => {
    expect(settlesAt(() => 120)).toBeLessThan(400)
  })

  it('does not take the black first pictures for a steady one', () => {
    expect(settlesAt((ms) => (ms < 700 ? 0 : 90))).toBeGreaterThan(900)
  })

  it('lets someone move in front of it', () => {
    expect(settlesAt((ms) => 100 + 2.5 * Math.sin(ms / 90))).toBeLessThan(500)
  })

  it('gives up waiting in a dark room and under a flickering light', () => {
    expect(settlesAt(() => 2)).toBeLessThan(MAX_SETTLE_MS + 2 * FRAME_MS)
    expect(settlesAt((ms) => 80 + 60 * Math.sin(ms / 70))).toBeLessThan(MAX_SETTLE_MS + 2 * FRAME_MS)
  })

  it('does not wait where the page cannot read the picture', () => {
    expect(settlesAt(() => null)).toBe(0)
  })
})
