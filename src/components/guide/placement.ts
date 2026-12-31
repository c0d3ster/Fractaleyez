import type { Rect } from '../mobile/shellChrome'

// Where the eye and its bubble go, from measured rects, kept free of the DOM so it can be tested. Everything is in px from the page's top
// left. The eye is beside the bubble, so the tail is on the bubble's left or right, except at the welcome, where it is over it.
// Also how far the menu scrolls to show what the eye points at.

export type { Rect }
export type Point = { x: number; y: number }
export type Size = { width: number; height: number }

export type BubblePlace = Point & {
  /** The room there is; a longer line scrolls inside. */
  maxHeight: number
  /** The side the eye is on, and how far down that side the tail points at it. */
  tail: { side: 'left' | 'right'; y: number } | { side: 'top' }
}

export type Placement = { eye: Point; bubble: BubblePlace | null }

export const BUBBLE_WIDTH = 330
export const PHONE_BUBBLE_WIDTH = 262
export const EYE_WIDTH = 56
export const PHONE_EYE_WIDTH = 48

/** Between the eye and the bubble, where the tail is. */
export const TAIL_GAP_PX = 12
export const PHONE_MARGIN_PX = 8
export const DESKTOP_MARGIN_PX = 16
const TARGET_GAP_PX = 14
/** The room kept over the dock for its on/off note and mute button (MobileShell.css: 42px, 10px up). Kept even while neither shows, so the eye doesn't hop when one does. */
export const DOCK_NOTE_ROOM_PX = 52
/** The bubble's name, a line and its buttons. With less room than this it may cover the obstacles instead. */
export const MIN_BUBBLE_HEIGHT_PX = 130
/** Keeps the tail off the bubble's round corners. */
const TAIL_INSET_PX = 20

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value))

/** The bubble's width: its design size, or what is left beside the eye on a narrower screen. */
export const bubbleWidth = (viewport: Rect, eyeWidth: number, phone: boolean): number => {
  const margin = phone ? PHONE_MARGIN_PX : DESKTOP_MARGIN_PX
  const room = viewport.right - viewport.left - margin * 2 - eyeWidth - TAIL_GAP_PX
  return Math.max(0, Math.min(phone ? PHONE_BUBBLE_WIDTH : BUBBLE_WIDTH, room))
}

/** The same with the eye over the bubble instead of beside it. */
export const centeredBubbleWidth = (viewport: Rect): number =>
  Math.max(0, Math.min(BUBBLE_WIDTH, viewport.right - viewport.left - DESKTOP_MARGIN_PX * 2))

/** The eye in the middle of the screen and the bubble under it, both moved up only for a bubble with no room there: the welcome, on every device. */
export const placeAtCenter = ({ viewport, eye, bubble }: Omit<DesktopInput, 'target'>): Placement => {
  const top = viewport.top + DESKTOP_MARGIN_PX
  const bottom = viewport.bottom - DESKTOP_MARGIN_PX
  const middle = (viewport.left + viewport.right) / 2
  const maxHeight = Math.max(0, bottom - top - eye.height - TAIL_GAP_PX)
  const under = bubble ? TAIL_GAP_PX + Math.min(bubble.height, maxHeight) : 0
  const y = Math.max(top, Math.min((viewport.top + viewport.bottom - eye.height) / 2, bottom - under - eye.height))
  return {
    eye: { x: middle - eye.width / 2, y },
    bubble: bubble && { x: middle - bubble.width / 2, y: y + eye.height + TAIL_GAP_PX, maxHeight, tail: { side: 'top' } },
  }
}

/** Whether any of `rect` can be seen: a closed sidebar's controls are still in the page, off its edge. */
export const isOnScreen = (rect: Rect, viewport: Rect): boolean =>
  Math.min(rect.right, viewport.right) > Math.max(rect.left, viewport.left)
  && Math.min(rect.bottom, viewport.bottom) > Math.max(rect.top, viewport.top)

const overlapArea = (a: Rect, b: Rect): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))

const tailY = (eyeMiddle: number, bubbleTop: number, bubbleHeight: number): number =>
  clamp(eyeMiddle - bubbleTop, Math.min(TAIL_INSET_PX, bubbleHeight / 2), Math.max(bubbleHeight - TAIL_INSET_PX, bubbleHeight / 2))

export type DesktopInput = {
  /** What can be seen, without the safe areas. */
  viewport: Rect
  eye: Size
  /** The bubble as measured, or null for the eye alone. */
  bubble: Size | null
  /** What the step points at. Null, or off the screen, puts the eye at the bottom of the center line. */
  target: Rect | null
}

/** How far the eye's middle is over the bottom while it points at nothing. A taller bubble reaches up from there, so the eye stays where it is. */
export const REST_LIFT_PX = 70

/**
 * Beside the target: on its right, else its left, else under or over it, and never past the viewport's edges. With room nowhere, on the
 * side with the most of it or on the center line, whichever covers less of the target.
 */
export const placeOnDesktop = ({ viewport, eye, bubble, target }: DesktopInput): Placement => {
  const left = viewport.left + DESKTOP_MARGIN_PX
  const top = viewport.top + DESKTOP_MARGIN_PX
  const right = viewport.right - DESKTOP_MARGIN_PX
  const bottom = viewport.bottom - DESKTOP_MARGIN_PX
  const maxHeight = Math.max(0, bottom - top)
  const bubbleHeight = Math.min(bubble?.height ?? 0, maxHeight)
  const width = eye.width + (bubble ? TAIL_GAP_PX + bubble.width : 0)
  const height = Math.max(eye.height, bubbleHeight)

  // `x` is the pair's left edge and `line` the line the eye is centered on.
  const place = (x: number, line: number, eyeSide: 'left' | 'right'): Placement => {
    const pairLeft = clamp(x, left, Math.max(left, right - width))
    const eyeY = clamp(line - eye.height / 2, top, Math.max(top, bottom - eye.height))
    const eyeX = eyeSide === 'left' ? pairLeft : pairLeft + width - eye.width
    if (!bubble) return { eye: { x: eyeX, y: eyeY }, bubble: null }
    const bubbleY = clamp(line - bubbleHeight / 2, top, Math.max(top, bottom - bubbleHeight))
    return {
      eye: { x: eyeX, y: eyeY },
      bubble: {
        x: eyeSide === 'left' ? pairLeft + eye.width + TAIL_GAP_PX : pairLeft,
        y: bubbleY,
        maxHeight,
        tail: { side: eyeSide, y: tailY(eyeY + eye.height / 2, bubbleY, bubbleHeight) },
      },
    }
  }

  const atRest = (): Placement => place((left + right - eye.width) / 2, bottom - REST_LIFT_PX, 'left')
  if (!target || !isOnScreen(target, viewport)) return atRest()

  // Only what shows of it counts, so a long section scrolled half away is still pointed at where it can be seen.
  const seen: Rect = {
    left: Math.max(target.left, viewport.left),
    top: Math.max(target.top, viewport.top),
    right: Math.min(target.right, viewport.right),
    bottom: Math.min(target.bottom, viewport.bottom),
  }
  const middle = (seen.top + seen.bottom) / 2
  if (seen.right + TARGET_GAP_PX + width <= right) return place(seen.right + TARGET_GAP_PX, middle, 'left')
  if (seen.left - TARGET_GAP_PX - width >= left) return place(seen.left - TARGET_GAP_PX - width, middle, 'right')
  const under = seen.bottom + TARGET_GAP_PX
  if (under + height <= bottom) return place(seen.left, under + height / 2, 'left')
  if (seen.top - TARGET_GAP_PX - height >= top) return place(seen.left, seen.top - TARGET_GAP_PX - height / 2, 'left')

  // What takes the target's clicks is the bubble, or the eye when it is alone.
  const covered = ({ eye: at, bubble: placed }: Placement): number => overlapArea(seen, placed && bubble
    ? { left: placed.x, top: placed.y, right: placed.x + bubble.width, bottom: placed.y + bubbleHeight }
    : { left: at.x, top: at.y, right: at.x + eye.width, bottom: at.y + eye.height })
  const beside = right - seen.right >= seen.left - left
    ? place(seen.right + TARGET_GAP_PX, middle, 'left')
    : place(seen.left - TARGET_GAP_PX - width, middle, 'right')
  const below = atRest()
  return covered(below) < covered(beside) ? below : beside
}

export type PhoneInput = Omit<DesktopInput, 'target'> & {
  /** The top of the open sheet, or null with none open. */
  sheetTop: number | null
  /** The top of the dock where it rests, also while it is faded or slid away for a gesture (it comes back there), or null without one. */
  dockTop: number | null
  /** What the bubble stays under: the badge, the gesture readout, the camera's status and the sound hint's text. */
  obstacles: readonly Rect[]
}

/** At the left, over the open sheet, else over the dock and its note, else at the bottom. */
export const placeOnPhone = ({ viewport, eye, bubble, sheetTop, dockTop, obstacles }: PhoneInput): Placement => {
  const ceiling = viewport.top + PHONE_MARGIN_PX
  const overNote = dockTop === null ? viewport.bottom : dockTop - DOCK_NOTE_ROOM_PX
  // A phone held sideways may not have room for both the bubble and the dock's note, and then the bubble covers the note.
  const isTight = overNote - PHONE_MARGIN_PX - ceiling < MIN_BUBBLE_HEIGHT_PX
  const shelf = sheetTop ?? (isTight ? dockTop ?? viewport.bottom : overNote)
  // The keyboard can cover the sheet, so never lower than what can be seen.
  const floor = Math.min(shelf, viewport.bottom) - PHONE_MARGIN_PX
  const eyePoint: Point = { x: viewport.left + PHONE_MARGIN_PX, y: Math.max(ceiling, floor - eye.height) }
  if (!bubble) return { eye: eyePoint, bubble: null }

  const x = eyePoint.x + eye.width + TAIL_GAP_PX
  const clear = obstacles
    .filter((obstacle) => obstacle.left < x + bubble.width && obstacle.right > x)
    .reduce((lowest, obstacle) => Math.max(lowest, obstacle.bottom + PHONE_MARGIN_PX), ceiling)
  const maxHeight = Math.max(0, floor - clear >= MIN_BUBBLE_HEIGHT_PX ? floor - clear : floor - ceiling)
  const height = Math.min(bubble.height, maxHeight)
  const y = floor - height
  return { eye: eyePoint, bubble: { x, y, maxHeight, tail: { side: 'left', y: tailY(eyePoint.y + eye.height / 2, y, height) } } }
}

/** Farther than this in one go is a move to somewhere else, which fades with reduced motion. */
const HOP_PX = 60

export const isHop = (from: Placement, to: Placement): boolean => Math.hypot(to.eye.x - from.eye.x, to.eye.y - from.eye.y) > HOP_PX

export const samePlacement = (a: Placement, b: Placement): boolean => JSON.stringify(a) === JSON.stringify(b)

export type Span = { top: number; bottom: number }

/** How far from the edges of the menu a control has to be to count as in view. */
export const REVEAL_MARGIN_PX = 24

/**
 * How far to scroll what shows through `frame` so that a control is properly in view: into the middle, or from its top when it is too tall
 * for that. 0 when it is in view already.
 */
export const revealScroll = (control: Span, frame: Span): number => {
  const top = frame.top + REVEAL_MARGIN_PX
  const bottom = frame.bottom - REVEAL_MARGIN_PX
  const height = control.bottom - control.top
  if (height > bottom - top) return control.top <= top && control.bottom >= bottom ? 0 : control.top - top
  if (control.top >= top && control.bottom <= bottom) return 0
  return control.top - (frame.top + frame.bottom - height) / 2
}
