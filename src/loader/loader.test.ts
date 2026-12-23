import { describe, expect, it } from 'vitest'

import { LoaderProgress } from './progress'
import { letterLook } from './title-look'

const COUNT = 11

describe('LoaderProgress', () => {
  it('follows the download, and leaves room for starting the model', () => {
    const progress = new LoaderProgress()
    expect(progress.step({ phase: 'downloading', percent: 50, isDone: false }, 60_000)).toBeCloseTo(0.425)
    expect(progress.step({ phase: 'starting', percent: 0, isDone: false }, 60_000)).toBeCloseTo(0.97)
  })

  it('waits a moment to see if a download begins, then moves on without one', () => {
    const progress = new LoaderProgress()
    expect(progress.step({ phase: 'starting', percent: 0, isDone: false }, 800)).toBeLessThan(0.05)
    expect(progress.step({ phase: 'starting', percent: 0, isDone: false }, 1800)).toBeGreaterThan(0.5)
  })

  it('never goes back when the download begins after a moment of starting', () => {
    const progress = new LoaderProgress()
    const before = progress.step({ phase: 'starting', percent: 0, isDone: false }, 300)
    expect(progress.step({ phase: 'downloading', percent: 0, isDone: false }, 300)).toBe(before)
  })

  it('is complete only once it is done', () => {
    const progress = new LoaderProgress()
    progress.step({ phase: 'starting', percent: 0, isDone: false }, 1000)
    expect(progress.step({ phase: 'on', percent: 0, isDone: false }, 600_000)).toBeLessThan(1)
    expect(progress.step({ phase: 'on', percent: 0, isDone: true }, 5000)).toBe(1)
  })
})

describe('letterLook', () => {
  it('starts large, dim and blurred, spread out from the middle', () => {
    const [first, middle, last] = [0, 5, 10].map((index) => letterLook(0, index, COUNT))
    expect(middle).toEqual({ offsetEm: 0, scale: 1.6, blurPx: 10.5, opacity: 0.4 })
    expect(first?.offsetEm).toBe(-(last?.offsetEm ?? 0))
  })

  it('is sharp from a third of the way, while the letters are still drawing together', () => {
    const { blurPx, offsetEm } = letterLook(0.35, 10, COUNT)
    expect(blurPx).toBe(0)
    expect(offsetEm).toBeGreaterThan(0.5)
  })

  it('ends as plain text', () => {
    expect(letterLook(1, 10, COUNT)).toEqual({ offsetEm: 0, scale: 1, blurPx: 0, opacity: 1 })
  })
})
