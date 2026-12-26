import { describe, expect, it } from 'vitest'

import { FULL_BOUNDS } from '../../utils/opaqueBounds'
import { FOCUS_DOT_MAX_PX, FOCUS_DOT_MIN_PX, focusDotSize, focusSpot, frameRect, heldAction, hitTest, LogoPadState, moveFocus, moveLogo, PadSize, visibleRect } from './logoPadGeometry'

const pad: PadSize = { width: 300, height: 200 }
const state: LogoPadState = { x: 0.5, y: 0.5, focusX: 0.5, focusY: 0.5, size: 0.5, aspect: 1, bounds: FULL_BOUNDS } // 100px square, centered

describe('focusSpot', () => {
  it('is the logo center at the middle of the image', () => {
    expect(focusSpot(state, pad)).toEqual({ x: 0.5, y: 0.5 })
  })

  it('moves with the logo and scales with its size', () => {
    const spot = focusSpot({ ...state, x: 0.2, y: 0.3, focusX: 1, focusY: 0 }, pad)
    expect(spot.x).toBeCloseTo(0.2 + 0.5 * (100 / 300))
    expect(spot.y).toBeCloseTo(0.3 - 0.5 * 0.5)
  })
})

describe('frameRect', () => {
  it('takes the image shape: a 2:1 image is twice as wide as it is tall', () => {
    const rect = frameRect({ ...state, aspect: 2 }, pad)
    expect(rect.width).toBeCloseTo(200 / 300)
    expect(rect.height).toBeCloseTo(0.5)
    expect(rect.left).toBeCloseTo(0.5 - 100 / 300)
  })
})

describe('visibleRect', () => {
  it('is the whole frame for fully visible images', () => {
    const rect = visibleRect(state, pad)
    expect(rect.left).toBeCloseTo(0.5 - 100 / 300 / 2)
    expect(rect.top).toBeCloseTo(0.25)
    expect(rect.width).toBeCloseTo(100 / 300)
    expect(rect.height).toBeCloseTo(0.5)
  })

  it('is the visible band of a frame with see-through margins', () => {
    const rect = visibleRect({ ...state, bounds: { left: 0, top: 0.25, right: 1, bottom: 0.75 } }, pad)
    expect(rect.top).toBeCloseTo(0.25 + 0.125)
    expect(rect.height).toBeCloseTo(0.25)
    expect(rect.width).toBeCloseTo(100 / 300)
  })
})

describe('hitTest', () => {
  it('grabs the zoom point first when Zoom is on', () => {
    expect(hitTest({ x: 0.5, y: 0.5 }, state, pad, true)).toBe('focus')
  })

  it('grabs the logo body when Zoom is off, even over the zoom point', () => {
    expect(hitTest({ x: 0.5, y: 0.5 }, state, pad, false)).toBe('logo')
  })

  it('grabs the body away from the zoom point', () => {
    expect(hitTest({ x: 0.6, y: 0.6 }, state, pad, true)).toBe('logo')
  })

  it('treats the see-through margin as empty pad', () => {
    const banded = { ...state, bounds: { left: 0, top: 0.25, right: 1, bottom: 0.75 } }
    expect(hitTest({ x: 0.5, y: 0.3 }, banded, pad, false)).toBe('empty')
    expect(hitTest({ x: 0.5, y: 0.45 }, banded, pad, false)).toBe('logo')
  })

  it('finds empty pad outside the logo', () => {
    expect(hitTest({ x: 0.95, y: 0.05 }, state, pad, true)).toBe('empty')
  })
})

describe('moveLogo', () => {
  it('keeps the grab offset', () => {
    expect(moveLogo({ x: 0.6, y: 0.6 }, { x: -0.1, y: 0.05 })).toEqual({ x: 0.5, y: 0.65 })
  })

  it('limits the center to the configured range', () => {
    expect(moveLogo({ x: 1.4, y: -0.3 }, { x: 0, y: 0 })).toEqual({ x: 1, y: 0 })
  })
})

describe('moveFocus', () => {
  it('maps the pointer back to a place in the image', () => {
    const focus = moveFocus({ x: 0.5 + 100 / 300 / 4, y: 0.5 - 0.125 }, { x: 0, y: 0 }, state, pad)
    expect(focus.x).toBeCloseTo(0.75)
    expect(focus.y).toBeCloseTo(0.25)
  })

  it('stays inside the image', () => {
    expect(moveFocus({ x: 0, y: 1 }, { x: 0, y: 0 }, state, pad)).toEqual({ x: 0, y: 1 })
  })

  it('stays inside the visible part of the image', () => {
    const banded = { ...state, bounds: { left: 0, top: 0.25, right: 1, bottom: 0.75 } }
    expect(moveFocus({ x: 0.5, y: 0 }, { x: 0, y: 0 }, banded, pad).y).toBe(0.25)
    expect(moveFocus({ x: 0.5, y: 1 }, { x: 0, y: 0 }, banded, pad).y).toBe(0.75)
  })
})

describe('focusDotSize', () => {
  it('is a share of the logo, so a small logo gets a smaller dot', () => {
    const sizeAt = (size: number): number => focusDotSize({ ...state, size }, pad)
    expect(sizeAt(0.2)).toBeLessThan(sizeAt(0.3))
    expect(sizeAt(0.25)).toBeCloseTo(13) // a 50px logo
  })

  it('stays within a readable range', () => {
    expect(focusDotSize({ ...state, size: 0.01 }, pad)).toBe(FOCUS_DOT_MIN_PX)
    expect(focusDotSize({ ...state, size: 1 }, pad)).toBe(FOCUS_DOT_MAX_PX)
  })

  it('follows the smaller side of the logo', () => {
    const wide = focusDotSize({ ...state, size: 0.25, aspect: 3 }, pad)
    expect(wide).toBeCloseTo(focusDotSize({ ...state, size: 0.25, aspect: 1 }, pad))
  })

  it('shrinks the area that grabs the dot along with it', () => {
    const elevenPixelsRight = (size: number): 'focus' | 'logo' | 'empty' =>
      hitTest({ x: 0.5 + 11 / 300, y: 0.5 }, { ...state, size }, pad, true)
    expect(elevenPixelsRight(0.25)).toBe('focus')
    expect(elevenPixelsRight(0.1)).not.toBe('focus')
  })
})

describe('heldAction', () => {
  const SLOP = 12
  type Press = { writes: number; releases: number }
  // A press and the moves after it, as the pad and the drag on the visual run them: each step is how far the pointer is from where it landed.
  const play = (follows: boolean, travels: readonly number[]): Press => {
    const held = { follows, released: false }
    return [0, ...travels].reduce<Press>((press, travel) => {
      const action = heldAction(held, travel, SLOP)
      if (action === 'release') held.released = true
      return { writes: press.writes + (action === 'none' ? 0 : 1), releases: press.releases + (action === 'release' ? 1 : 0) }
    }, { writes: 0, releases: 0 })
  }

  it('moves a logo that is not following with every step, the press itself included (an empty spot on the pad snaps it there)', () => {
    expect(play(false, [])).toEqual({ writes: 1, releases: 0 })
    expect(play(false, [3, 20, 60])).toEqual({ writes: 4, releases: 0 })
  })

  it('writes nothing for a press on a logo that follows someone, and does not turn the Third eye off: a click is not a drag', () => {
    expect(play(true, [])).toEqual({ writes: 0, releases: 0 })
    expect(play(true, [2, 5, SLOP - 1, 0])).toEqual({ writes: 0, releases: 0 })
  })

  it('turns the Third eye off once the press has moved a tap\'s slop, once, and moves the logo with that step and the rest of the drag', () => {
    expect(play(true, [SLOP])).toEqual({ writes: 1, releases: 1 })
    expect(play(true, [4, 30, 80, 200, 3])).toEqual({ writes: 4, releases: 1 })
  })

  it('goes by what the logo did when it was pressed: the next press, with the Third eye off, moves it as ever', () => {
    expect(play(true, [40])).toEqual({ writes: 1, releases: 1 })
    expect(play(false, [40])).toEqual({ writes: 2, releases: 0 })
  })
})
