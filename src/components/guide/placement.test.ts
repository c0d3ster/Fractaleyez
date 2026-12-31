import { describe, expect, it } from 'vitest'

import {
  bubbleWidth, centeredBubbleWidth, DESKTOP_MARGIN_PX, DOCK_NOTE_ROOM_PX, isHop, isOnScreen, MIN_BUBBLE_HEIGHT_PX, PHONE_MARGIN_PX, placeAtCenter, type Placement, placeOnDesktop, placeOnPhone,
  type Rect, REST_LIFT_PX, REVEAL_MARGIN_PX, revealScroll, type Size, TAIL_GAP_PX,
} from './placement'

const screen = (width: number, height: number): Rect => ({ left: 0, top: 0, right: width, bottom: height })

const bubbleRect = ({ bubble }: Placement, size: Size): Rect => {
  if (!bubble) throw new Error('no bubble')
  return { left: bubble.x, top: bubble.y, right: bubble.x + size.width, bottom: bubble.y + Math.min(size.height, bubble.maxHeight) }
}
const eyeRect = (placement: Placement, size: Size): Rect =>
  ({ left: placement.eye.x, top: placement.eye.y, right: placement.eye.x + size.width, bottom: placement.eye.y + size.height })

const overlap = (a: Rect, b: Rect): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
const inside = (rect: Rect, outer: Rect): boolean => rect.left >= outer.left && rect.top >= outer.top && rect.right <= outer.right && rect.bottom <= outer.bottom

describe('bubbleWidth', () => {
  it('is the design width where it fits', () => {
    expect(bubbleWidth(screen(1440, 900), 56, false)).toBe(330)
    expect(bubbleWidth(screen(390, 844), 48, true)).toBe(262)
  })

  it('shrinks to fit a 320px phone', () => {
    expect(bubbleWidth(screen(320, 568), 48, true)).toBe(320 - 8 - 48 - TAIL_GAP_PX - 8)
  })
})

describe('placeAtCenter', () => {
  const eye = { width: 140, height: 91 }

  it.each([
    ['desktop', screen(1440, 900)],
    ['phone', screen(390, 844)],
    ['small phone', screen(320, 568)],
  ])('has the eye in the very middle, with the bubble under it: %s', (_name, viewport) => {
    const bubble = { width: centeredBubbleWidth(viewport), height: 130 }
    const placement = placeAtCenter({ viewport, eye, bubble })
    const [eyeBox, bubbleBox] = [eyeRect(placement, eye), bubbleRect(placement, bubble)]
    expect((eyeBox.left + eyeBox.right) / 2).toBe(viewport.right / 2)
    expect((bubbleBox.left + bubbleBox.right) / 2).toBe(viewport.right / 2)
    expect((eyeBox.top + eyeBox.bottom) / 2).toBe(viewport.bottom / 2)
    expect(bubbleBox.top - eyeBox.bottom).toBe(TAIL_GAP_PX)
    expect(inside(eyeBox, viewport) && inside(bubbleBox, viewport)).toBe(true)
    expect(placement.bubble?.tail).toEqual({ side: 'top' })
  })

  it('moves both up on a screen too short for the bubble under the middle, by no more than it takes', () => {
    const viewport = screen(667, 320)
    const bubble = { width: centeredBubbleWidth(viewport), height: 130 }
    const placement = placeAtCenter({ viewport, eye, bubble })
    const [eyeBox, bubbleBox] = [eyeRect(placement, eye), bubbleRect(placement, bubble)]
    expect(bubbleBox.bottom).toBe(320 - DESKTOP_MARGIN_PX)
    expect(bubbleBox.top - eyeBox.bottom).toBe(TAIL_GAP_PX)
    expect(inside(eyeBox, viewport)).toBe(true)
  })

  it('lets a long line scroll rather than leave the screen', () => {
    const viewport = screen(667, 320)
    const bubble = { width: 330, height: 900 }
    expect(inside(bubbleRect(placeAtCenter({ viewport, eye, bubble }), bubble), viewport)).toBe(true)
  })
})

describe('placeOnDesktop', () => {
  const viewport = screen(1440, 900)
  const eye = { width: 56, height: 36 }
  const bubble = { width: 330, height: 150 }

  it('goes to the right of a sidebar target, the tail toward the eye', () => {
    const target = { left: 0, top: 380, right: 500, bottom: 420 }
    const placement = placeOnDesktop({ viewport, eye, bubble, target })
    expect(placement.eye.x).toBeGreaterThan(500)
    expect(placement.eye.y + 18).toBe(400)
    expect(placement.bubble?.x).toBe(placement.eye.x + 56 + TAIL_GAP_PX)
    expect(placement.bubble?.tail).toEqual({ side: 'left', y: 75 })
  })

  it('goes to the left of a target at the right edge', () => {
    const target = { left: 1380, top: 380, right: 1430, bottom: 420 }
    const placement = placeOnDesktop({ viewport, eye, bubble, target })
    expect(placement.eye.x + 56).toBeLessThan(1380)
    expect(placement.bubble?.x).toBeLessThan(placement.eye.x)
    expect(placement.bubble?.tail.side).toBe('right')
  })

  it.each([
    ['top', { left: 0, top: 0, right: 500, bottom: 20 }],
    ['bottom', { left: 0, top: 880, right: 500, bottom: 1200 }],
    ['full width', { left: 0, top: 300, right: 1440, bottom: 340 }],
    ['full width at the bottom', { left: 0, top: 800, right: 1440, bottom: 900 }],
  ])('stays in the viewport and off the target: %s', (_name, target) => {
    const placement = placeOnDesktop({ viewport, eye, bubble, target })
    expect(inside(eyeRect(placement, eye), viewport)).toBe(true)
    expect(inside(bubbleRect(placement, bubble), viewport)).toBe(true)
    expect(overlap(eyeRect(placement, eye), target)).toBe(false)
    expect(overlap(bubbleRect(placement, bubble), target)).toBe(false)
  })

  it('keeps the bubble off a target in a narrow window with room nowhere', () => {
    const narrow = screen(700, 600)
    const size = { width: 330, height: 160 }
    const target = { left: 0, top: 40, right: 320, bottom: 560 }
    const placement = placeOnDesktop({ viewport: narrow, eye, bubble: size, target })
    expect(inside(eyeRect(placement, eye), narrow)).toBe(true)
    expect(inside(bubbleRect(placement, size), narrow)).toBe(true)
    expect(overlap(bubbleRect(placement, size), target)).toBe(false)
  })

  it('points the tail at an eye held at the edge', () => {
    const placement = placeOnDesktop({ viewport, eye, bubble, target: { left: 0, top: 0, right: 500, bottom: 20 } })
    expect(placement.eye.y).toBe(DESKTOP_MARGIN_PX)
    expect(placement.bubble?.y).toBe(DESKTOP_MARGIN_PX)
    expect(placement.bubble?.tail).toEqual({ side: 'left', y: 20 })
  })

  it('has the eye on the center line, the bubble beside it, for a missing or off-screen target', () => {
    const missing = placeOnDesktop({ viewport, eye, bubble, target: null })
    const hidden = placeOnDesktop({ viewport, eye, bubble, target: { left: -500, top: 380, right: 0, bottom: 420 } })
    expect(hidden).toEqual(missing)
    expect(missing.bubble?.y).toBe(900 - DESKTOP_MARGIN_PX - 150)
    expect(missing.eye.x + 56 / 2).toBe(720)
    expect(missing.bubble?.x).toBe(720 + 56 / 2 + TAIL_GAP_PX)
  })

  it('keeps the eye there while the bubble grows, which only reaches up', () => {
    const placed = [90, 140, 300].map((height) => placeOnDesktop({ viewport, eye, bubble: { width: 330, height }, target: null }))
    placed.forEach((placement, index) => {
      expect(placement.eye).toEqual({ x: 720 - 28, y: 900 - DESKTOP_MARGIN_PX - REST_LIFT_PX - 18 })
      const { bottom } = bubbleRect(placement, { width: 330, height: [90, 140, 300][index] ?? 0 })
      expect(bottom).toBeLessThanOrEqual(900 - DESKTOP_MARGIN_PX)
    })
  })

  it('gives up the center line in a window too narrow for the bubble beside it', () => {
    const narrow = screen(700, 600)
    const placement = placeOnDesktop({ viewport: narrow, eye, bubble, target: null })
    expect(inside(bubbleRect(placement, bubble), narrow)).toBe(true)
    expect(placement.eye.x + 28).toBeLessThan(350)
  })

  it('places the eye alone without a bubble', () => {
    expect(placeOnDesktop({ viewport, eye, bubble: null, target: null }).bubble).toBeNull()
  })
})

describe('placeOnPhone', () => {
  const viewport = screen(390, 844)
  const eye = { width: 48, height: 31 }
  const bubble = { width: 262, height: 140 }
  const badge = { left: 330, top: 20, right: 374, bottom: 64 }
  const base = { viewport, eye, bubble, sheetTop: null, dockTop: 700, obstacles: [badge] }

  it('sits at the left over the dock, clear of its mute button and note', () => {
    const placement = placeOnPhone(base)
    const floor = 700 - DOCK_NOTE_ROOM_PX - PHONE_MARGIN_PX
    expect(placement.eye).toEqual({ x: 8, y: floor - 31 })
    expect(bubbleRect(placement, bubble).bottom).toBe(floor)
    expect(placement.bubble?.tail.side).toBe('left')
  })

  it('sits right over an open sheet, whatever the dock does', () => {
    const placement = placeOnPhone({ ...base, sheetTop: 470 })
    expect(bubbleRect(placement, bubble).bottom).toBe(470 - PHONE_MARGIN_PX)
    expect(placeOnPhone({ ...base, sheetTop: 470, dockTop: null })).toEqual(placement)
  })

  it('goes to the bottom of the safe area without a dock', () => {
    const placement = placeOnPhone({ ...base, viewport: { ...viewport, bottom: 810 }, dockTop: null })
    expect(bubbleRect(placement, bubble).bottom).toBe(810 - PHONE_MARGIN_PX)
  })

  it('stays over a keyboard that covers the sheet', () => {
    const placement = placeOnPhone({ ...base, viewport: { ...viewport, bottom: 400 }, sheetTop: 470 })
    expect(bubbleRect(placement, bubble).bottom).toBe(400 - PHONE_MARGIN_PX)
  })

  it('fits a 320px phone under the badge and readout, over the sheet', () => {
    const small = screen(320, 568)
    const size = { width: bubbleWidth(small, 48, true), height: 220 }
    const obstacles = [{ left: 260, top: 20, right: 304, bottom: 64 }, { left: 16, top: 20, right: 150, bottom: 70 }]
    const placement = placeOnPhone({ ...base, viewport: small, bubble: size, sheetTop: 228, obstacles })
    const rect = bubbleRect(placement, size)
    expect(inside(rect, small)).toBe(true)
    expect(obstacles.some((obstacle) => overlap(rect, obstacle))).toBe(false)
    expect(rect.bottom - rect.top).toBeGreaterThanOrEqual(MIN_BUBBLE_HEIGHT_PX)
  })

  it('covers the dock\'s note on a phone held sideways, to fit the offer', () => {
    const size = { width: 262, height: 137 }
    const placement = placeOnPhone({ ...base, viewport: screen(667, 320), bubble: size, dockTop: 178 })
    expect(placement.bubble?.maxHeight).toBeGreaterThanOrEqual(size.height)
    expect(bubbleRect(placement, size).bottom).toBe(178 - PHONE_MARGIN_PX)
  })

  it('covers the badge rather than lose its buttons when there is no room', () => {
    const placement = placeOnPhone({ ...base, sheetTop: 160 })
    expect(placement.bubble?.maxHeight).toBe(160 - PHONE_MARGIN_PX * 2)
  })
})

describe('isOnScreen', () => {
  it('needs some of the rect in the viewport', () => {
    expect(isOnScreen({ left: -500, top: 0, right: 0, bottom: 40 }, screen(100, 100))).toBe(false)
    expect(isOnScreen({ left: -500, top: 0, right: 1, bottom: 40 }, screen(100, 100))).toBe(true)
    expect(isOnScreen({ left: 10, top: 10, right: 10, bottom: 10 }, screen(100, 100))).toBe(false)
  })
})

describe('isHop', () => {
  it('tells a move to somewhere else from making room', () => {
    const at = (y: number): Placement => ({ eye: { x: 0, y }, bubble: null })
    expect(isHop(at(0), at(30))).toBe(false)
    expect(isHop(at(0), at(200))).toBe(true)
  })
})

describe('revealScroll', () => {
  const frame = { top: 100, bottom: 700 }

  it('leaves a control that is in view where it is', () => {
    expect(revealScroll({ top: 300, bottom: 400 }, frame)).toBe(0)
    expect(revealScroll({ top: 100 + REVEAL_MARGIN_PX, bottom: 700 - REVEAL_MARGIN_PX }, frame)).toBe(0)
  })

  it.each([
    ['below', { top: 900, bottom: 1000 }],
    ['above', { top: -300, bottom: -200 }],
    ['only just inside the edge', { top: 595, bottom: 695 }],
    ['half out of it', { top: 50, bottom: 150 }],
  ])('brings one that is %s into the middle', (_name, control) => {
    const by = revealScroll(control, frame)
    expect((control.top + control.bottom) / 2 - by).toBe(400)
  })

  it('shows one that is too tall from its top, unless it fills the view already', () => {
    const tall = { top: 650, bottom: 1450 }
    expect(tall.top - revealScroll(tall, frame)).toBe(100 + REVEAL_MARGIN_PX)
    expect(revealScroll({ top: 60, bottom: 860 }, frame)).toBe(0)
  })
})
