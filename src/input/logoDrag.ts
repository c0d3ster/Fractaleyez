// Drag the logo on the visual to move it, with the mouse or a finger. A press that lands on the logo's drawn outline grabs it and the
// logo follows the pointer 1:1, written to logo.positionX and logo.positionY through window.updateConfigItem (the same items the
// Logo Pad writes, so the pad, presets, resets and saving all follow), at most once per animation frame. A press anywhere else is
// left alone.
//
// While the logo follows someone (the Third eye) it is drawn on their forehead, not at its stored position. A click on it there writes
// nothing. Once the press has moved a tap's slop it turns the Third eye off and takes the logo along from where it is drawn (heldAction).
//
// Steering never sees a drag. The listeners are on the window in the capture phase, so they run before anything on the canvas.
// - Mouse: a press on the logo grabs it at once; that press, its moves and release are stopped there (stopImmediatePropagation).
//   The desktop steering listens to `mousemove`, which a pointer event cannot cancel, so it asks isLogoDragActive() and stands down.
// - Touch: a press on the logo only arms the drag, and the touch gestures (touchController.ts) see it as usual, so a tap or a
//   double-tap on the logo still steers or resets as it does anywhere. Once the finger moves past a tap's slop (TAP_SLOP_PX, the
//   gestures' own), the drag takes over: it cancels the gestures' pending tap (cancelPendingTap, so the release does not steer)
//   and stops that finger's moves from then on (its release still reaches the gestures, which end the press). A second finger
//   before that is a two-finger gesture and disarms the drag; one while the logo is held is stopped, so nothing starts under it.
// - Off the mobile shell (a laptop's touchscreen) nothing sets touch-action: none on the canvas, so the browser would take the
//   finger as a pan or pinch and cancel its pointer before it moved past the slop. A touch that lands on the logo (armed or held)
//   has its touchstart cancelled instead, which keeps the browser out of it; touches anywhere else keep their default.
// Anything else that reacts to presses or moves on the canvas should ask isLogoDragActive() or listen after these.

import { previewLock } from '../components/presets/previewLock'
import { cancelLongPressMenu, setLongPressPage } from './longPressMenu'
import { cancelPendingTap, hasActiveTouches } from './touchController'
import { TAP_SLOP_PX } from './touchGestures'
import { heldAction } from '../components/config/logoPadGeometry'
import { dragPosition, grabOffset, hitsLogo, ScreenPoint, toFraction } from './logoDragGeometry'

export type LogoDragSource = {
  canvas: HTMLCanvasElement
  /** The logo's drawn outline as fractions of the canvas, or null while it is not on screen (LayerPipeline.getLogoOutline). */
  getOutline: () => ScreenPoint[] | null
  /** Whether the logo is the Third eye's to place or not yet back from a head (logoFollows in plan.ts), so a drag also turns that off. */
  isFollowing: () => boolean
  /** Where the middle of the logo is drawn, in positionX and positionY's fractions, or null while it is not on screen (LayerPipeline.getLogoCenter). */
  getCenter: () => ScreenPoint | null
  /** The drag has just taken a following logo and is storing its position; `isStored` says once the config has it (LayerPipeline.dropLogo). */
  onRelease: (isStored: () => boolean) => void
}

export type LogoCursor = 'grab' | 'grabbing'

// How far outside the drawn outline a press still grabs the logo: a fingertip is not a pixel.
const MOUSE_SLACK_PX = 2
const TOUCH_SLACK_PX = 14

// A press on the logo, with where it landed in client pixels. `follows` is whether the logo was following someone then: such a press
// writes no position until it has turned the Third eye off, which sets `released`.
type Drag = { pointerId: number; grab: ScreenPoint; start: ScreenPoint; follows: boolean; released: boolean }
// A press on the logo that has not yet moved past a tap's slop (or, with the mouse, been held long enough).
type Armed = Drag

let source: LogoDragSource | null = null
let drag: Drag | null = null
let armed: Armed | null = null
// A mouse press on the logo grabs it once it moves past a tap's slop or is held this long; a quicker, stiller click steers the view
// to that spot instead, like a tap.
export const LOGO_HOLD_MS = 250
let holdTimer: number | null = null
// Counts the drags begun, so the mouse steering can tell that a press it saw start became a drag of the logo (logoDragsBegun).
let dragsBegun = 0
let hovering = false
let pending: ScreenPoint | null = null
let writeFrame: number | null = null

/** Whether the logo is being dragged: anything that steers or gestures from the pointer stands down while it is. */
export const isLogoDragActive = (): boolean => drag !== null

/** How many logo drags have begun; a press during which this changed was the logo's, so it must not steer. */
export const logoDragsBegun = (): number => dragsBegun

const clearHold = (): void => {
  if (holdTimer !== null) window.clearTimeout(holdTimer)
  holdTimer = null
}

/** The canvas cursor the logo asks for: grabbing while dragged, grab while the mouse is over it, else null (the canvas's own). */
export const getLogoCursor = (): LogoCursor | null => {
  if (drag) return 'grabbing'
  return hovering ? 'grab' : null
}

const flushWrite = (): void => {
  writeFrame = null
  if (!pending) return
  const { x, y } = pending
  pending = null
  const { positionX, positionY } = window.config.logo
  if (x !== positionX.value) window.updateConfigItem?.('logo', 'positionX', x)
  if (y !== positionY.value) window.updateConfigItem?.('logo', 'positionY', y)
}

const scheduleWrite = (position: ScreenPoint): void => {
  pending = position
  if (writeFrame === null) writeFrame = window.requestAnimationFrame(flushWrite)
}

/** Writes what is still waiting for a frame now, so a release never loses the end of the drag. */
const flushNow = (): void => {
  if (writeFrame !== null) window.cancelAnimationFrame(writeFrame)
  flushWrite()
}

const setCursor = (cursor: string): void => {
  if (source) source.canvas.style.cursor = cursor
}

const isOnCanvas = (event: PointerEvent): boolean => source !== null && event.target === source.canvas

const fractionOf = (event: PointerEvent): ScreenPoint => toFraction({ x: event.clientX, y: event.clientY }, source!.canvas.getBoundingClientRect())

/** Whether the pointer of `event` is over the logo as drawn, and the logo can be dragged at all right now. */
const isOverLogo = (event: PointerEvent): boolean => {
  if (!source || previewLock.isLocked()) return false
  const outline = source.getOutline()
  if (!outline) return false
  const slack = event.pointerType === 'mouse' ? MOUSE_SLACK_PX : TOUCH_SLACK_PX
  return hitsLogo({ x: event.clientX, y: event.clientY }, outline, source.canvas.getBoundingClientRect(), slack)
}

const stop = (event: PointerEvent): void => {
  event.stopImmediatePropagation()
  if (event.cancelable) event.preventDefault()
}

const endDrag = (event: PointerEvent | null): void => {
  armed = null
  clearHold()
  if (!drag) return
  flushNow()
  const { pointerId } = drag
  drag = null
  if (source?.canvas.hasPointerCapture?.(pointerId)) source.canvas.releasePointerCapture(pointerId)
  hovering = event !== null && event.pointerType === 'mouse' && isOverLogo(event)
  setCursor(hovering ? 'grab' : 'crosshair')
}

const beginDrag = (next: Drag): void => {
  drag = next
  dragsBegun++
  armed = null
  clearHold()
  source?.canvas.setPointerCapture?.(next.pointerId)
  hovering = false
  setCursor('grabbing')
}

const onPointerDown = (event: PointerEvent): void => {
  if (!isOnCanvas(event)) return
  // Another press while the logo is held belongs to no one: the gestures must not start steering under the drag.
  if (drag) {
    stop(event)
    return
  }
  const isMouse = event.pointerType === 'mouse'
  if (isMouse && event.button !== 0) return
  // A second finger makes it a two-finger gesture; so does a press while the touch gestures already track a finger (a pinch that
  // ends on the logo).
  if (!isMouse && (armed || hasActiveTouches())) {
    armed = null
    return
  }
  if (!isOverLogo(event)) return
  const { positionX, positionY } = window.config.logo
  const grab = grabOffset({ x: positionX.value, y: positionY.value }, fractionOf(event))
  armed = { pointerId: event.pointerId, grab, start: { x: event.clientX, y: event.clientY }, follows: source?.isFollowing() ?? false, released: false }
  if (!isMouse) return
  // The mouse press goes on to the steering, which steers on a click; held still, the logo takes it.
  clearHold()
  const held = armed
  holdTimer = window.setTimeout(() => {
    holdTimer = null
    if (armed === held) beginDrag(held)
  }, LOGO_HOLD_MS)
}

/** A press on the logo that moved past a tap's slop takes the pointer from the touch gestures or the mouse steering. */
const takeOverArmed = (event: PointerEvent): void => {
  if (!armed || event.pointerId !== armed.pointerId) return
  if (Math.hypot(event.clientX - armed.start.x, event.clientY - armed.start.y) < TAP_SLOP_PX) return
  if (event.pointerType !== 'mouse') {
    cancelPendingTap()
    // The finger's moves stop here from now on, so the long-press would never see it move and would open the menu mid-drag.
    cancelLongPressMenu()
  }
  stop(event)
  beginDrag(armed)
}

/** Takes a logo off the head it is drawn on, from where it is drawn now: the head may have moved since the press. */
const takeFromHead = (held: Drag, event: PointerEvent): void => {
  const { logo } = window.config
  const { positionX, positionY } = logo
  const pointer = fractionOf(event)
  held.grab = grabOffset(source?.getCenter() ?? { x: positionX.value, y: positionY.value }, pointer)
  const position = dragPosition(pointer, held.grab)
  // Any write makes a new logo section. With the position already the one stored there is none to wait for.
  const isSame = positionX.value === position.x && positionY.value === position.y
  source?.onRelease(() => isSame || window.config.logo !== logo)
  // Both in this event, so the config gets them together and the logo never shows at the position stored before.
  pending = position
  flushNow()
  window.updateConfigItem?.('people', 'thirdEye', false)
}

const onPointerMove = (event: PointerEvent): void => {
  if (!drag) takeOverArmed(event)
  if (drag && event.pointerId === drag.pointerId) {
    stop(event)
    // A premium preview locks the config, the logo's position included.
    if (previewLock.isLocked()) {
      endDrag(event)
      return
    }
    const action = heldAction(drag, Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y), TAP_SLOP_PX)
    if (action === 'move') scheduleWrite(dragPosition(fractionOf(event), drag.grab))
    if (action === 'release') {
      drag.released = true
      takeFromHead(drag, event)
    }
    return
  }
  // The cursor (main.ts reads getLogoCursor on every mouse move) follows only a mouse with no button down.
  if (!drag && event.pointerType === 'mouse') hovering = event.buttons === 0 && isOnCanvas(event) && isOverLogo(event)
}

const onPointerEnd = (event: PointerEvent): void => {
  if (armed && event.pointerId === armed.pointerId) {
    armed = null
    clearHold()
  }
  if (!drag || event.pointerId !== drag.pointerId) return
  // A touch's release goes on to the gestures, which end the press they started (its tap was cancelled, so it does not steer).
  if (event.pointerType === 'mouse') stop(event)
  endDrag(event)
}

// touchstart comes after pointerdown, so a finger on the logo is already armed (or the logo already held) by the time it arrives.
const onTouchStart = (event: TouchEvent): void => {
  if ((armed || drag) && event.cancelable) event.preventDefault()
}

const onLockChange = (): void => {
  if (previewLock.isLocked()) {
    endDrag(null)
    hovering = false
  }
}

/** Starts dragging the logo on `canvas`. Returns the stop. */
export const startLogoDrag = (next: LogoDragSource): (() => void) => {
  source = next
  const options = { capture: true }
  window.addEventListener('pointerdown', onPointerDown, options)
  window.addEventListener('pointermove', onPointerMove, options)
  window.addEventListener('pointerup', onPointerEnd, options)
  window.addEventListener('pointercancel', onPointerEnd, options)
  // Not passive, or it could not cancel; on the canvas only, so touches elsewhere on the page are not held up.
  next.canvas.addEventListener('touchstart', onTouchStart, { passive: false })
  const unsubscribeLock = previewLock.subscribe(onLockChange)
  // A long-press that started on the logo (and never moved enough to become a drag) opens the menu on the Logo page.
  setLongPressPage(() => (armed ? 'logo' : undefined))
  return () => {
    setLongPressPage(() => undefined)
    endDrag(null)
    window.removeEventListener('pointerdown', onPointerDown, options)
    window.removeEventListener('pointermove', onPointerMove, options)
    window.removeEventListener('pointerup', onPointerEnd, options)
    window.removeEventListener('pointercancel', onPointerEnd, options)
    next.canvas.removeEventListener('touchstart', onTouchStart)
    unsubscribeLock()
    hovering = false
    source = null
  }
}
