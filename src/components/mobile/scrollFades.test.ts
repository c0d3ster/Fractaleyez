import { describe, expect, it } from 'vitest'

import { NO_FADES, sameFades, SCROLL_EDGE_SLACK_PX, scrollFades } from './scrollFades'

const row = { scrollWidth: 600, clientWidth: 300 }

describe('scrollFades', () => {
  it('shows only the right fade at the start of a row that overflows', () => {
    expect(scrollFades({ ...row, scrollLeft: 0 })).toEqual({ left: false, right: true })
  })

  it('shows both fades in the middle', () => {
    expect(scrollFades({ ...row, scrollLeft: 150 })).toEqual({ left: true, right: true })
  })

  it('shows only the left fade at the end', () => {
    expect(scrollFades({ ...row, scrollLeft: 300 })).toEqual({ left: true, right: false })
  })

  it('shows no fade on a row that fits', () => {
    expect(scrollFades({ scrollLeft: 0, scrollWidth: 300, clientWidth: 300 })).toEqual(NO_FADES)
    expect(scrollFades({ scrollLeft: 0, scrollWidth: 200, clientWidth: 300 })).toEqual(NO_FADES)
  })

  it('treats a fractional position within the slack of an end as that end', () => {
    expect(scrollFades({ ...row, scrollLeft: SCROLL_EDGE_SLACK_PX - 0.5 }).left).toBe(false)
    expect(scrollFades({ ...row, scrollLeft: 300 - SCROLL_EDGE_SLACK_PX + 0.5 }).right).toBe(false)
    expect(scrollFades({ scrollLeft: 0, scrollWidth: 300.6, clientWidth: 300 }).right).toBe(false)
  })

  it('treats an overscrolled position past either end as that end', () => {
    expect(scrollFades({ ...row, scrollLeft: -20 })).toEqual({ left: false, right: true })
    expect(scrollFades({ ...row, scrollLeft: 340 })).toEqual({ left: true, right: false })
  })

  it('takes a custom slack', () => {
    expect(scrollFades({ ...row, scrollLeft: 4 }, 5).left).toBe(false)
    expect(scrollFades({ ...row, scrollLeft: 6 }, 5).left).toBe(true)
  })
})

describe('sameFades', () => {
  it('compares both edges', () => {
    expect(sameFades({ left: true, right: false }, { left: true, right: false })).toBe(true)
    expect(sameFades({ left: true, right: false }, { left: true, right: true })).toBe(false)
  })
})
