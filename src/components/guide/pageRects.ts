import { isOnScreen, type Rect, revealScroll } from './placement'

// What the guide measures of the page.

export const toRect = ({ left, top, right, bottom }: DOMRect): Rect => ({ left, top, right, bottom })

/** What can be seen (a keyboard covers part of the page), without the safe areas, which are the layer's padding. */
export const readViewport = (layer: HTMLElement): Rect => {
  const { left, top, right, bottom } = layer.getBoundingClientRect()
  const style = getComputedStyle(layer)
  const seen = window.visualViewport
  return {
    left: Math.max(left + parseFloat(style.paddingLeft), seen ? seen.offsetLeft : left),
    top: Math.max(top + parseFloat(style.paddingTop), seen ? seen.offsetTop : top),
    right: Math.min(right - parseFloat(style.paddingRight), seen ? seen.offsetLeft + seen.width : right),
    bottom: Math.min(bottom - parseFloat(style.paddingBottom), seen ? seen.offsetTop + seen.height : bottom),
  }
}

/** The part of `rect` inside `frame`; empty, with its sides crossed, when there is none. */
export const clipTo = (rect: Rect, frame: Rect): Rect => ({
  left: Math.max(rect.left, frame.left),
  top: Math.max(rect.top, frame.top),
  right: Math.min(rect.right, frame.right),
  bottom: Math.min(rect.bottom, frame.bottom),
})

export type FoundTarget = {
  element: HTMLElement
  /** The part of it that shows, or while it is scrolled away the part of the menu it would show in. */
  rect: Rect
  /** Which way it is scrolled out of view. */
  away: 'up' | 'down' | null
}

/** With less of a control showing than this it is scrolled away. */
const MIN_SHOWN_PX = 12

const isEmpty = ({ left, top, right, bottom }: Rect): boolean => right <= left || bottom <= top

const scrollsDown = (element: HTMLElement): boolean => /auto|scroll/.test(getComputedStyle(element).overflowY) && element.scrollHeight > element.clientHeight

/** Where an element shows, or which way it is scrolled away. Null when it isn't there: folded in, not laid out, or in a menu that is closed. */
const lookFor = (element: HTMLElement, viewport: Rect): FoundTarget | null => {
  const box = toRect(element.getBoundingClientRect())
  if (isEmpty(box)) return null
  const enough = Math.min(MIN_SHOWN_PX, box.bottom - box.top)
  let rect = box
  let away: FoundTarget['away'] = null
  for (let around = element.parentElement; around && around !== document.body; around = around.parentElement) {
    if (getComputedStyle(around).overflowY === 'visible') continue
    const frame = toRect(around.getBoundingClientRect())
    const shown = clipTo(rect, frame)
    if (!away && scrollsDown(around) && shown.right > shown.left && shown.bottom - shown.top < enough) {
      away = rect.top + rect.bottom < frame.top + frame.bottom ? 'up' : 'down'
      // From here on it is the menu around it that has to show.
      rect = { ...frame, left: shown.left, right: shown.right }
    } else {
      rect = shown
    }
    if (isEmpty(rect)) return null
  }
  return isOnScreen(rect, viewport) ? { element, rect, away } : null
}

/** The control with that `data-tour` name, in view or scrolled out of it. Null when neither. */
export const findTarget = (target: string, viewport: Rect): FoundTarget | null => {
  const found = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${CSS.escape(target)}"]`), (element) => lookFor(element, viewport))
    .filter((each) => each !== null)
  return found.find(({ away }) => away === null) ?? found[0] ?? null
}

/** The target's rect, out to the edge of the sidebar when it is in there, so the eye doesn't cover the controls next to it. */
export const besideMenu = ({ element, rect }: FoundTarget): Rect => {
  const sidebar = element.closest('.sidebar-content')
  return sidebar ? { ...rect, right: Math.max(rect.right, sidebar.getBoundingClientRect().right) } : rect
}

const MENUS = '.sidebar-content, .bottom-sheet'

/** Whether the sidebar or a sheet is sliding, so nothing in it is where it will be. */
export const isMenuSliding = (): boolean => Array.from(document.querySelectorAll(MENUS)).some((menu) => menu.getAnimations().length > 0)

const scrollerOf = (element: HTMLElement): HTMLElement | null => {
  for (let around = element.parentElement; around && around !== document.body; around = around.parentElement) {
    if (scrollsDown(around)) return around
  }
  return null
}

/** How far the menu has to scroll for the control to be properly in view. 0 when it is, or when nothing scrolls. */
export const missingScroll = (element: HTMLElement): number => {
  const scroller = scrollerOf(element)
  if (!scroller) return 0
  const by = revealScroll(element.getBoundingClientRect(), scroller.getBoundingClientRect())
  // There may be nothing left to scroll that way.
  const max = scroller.scrollHeight - scroller.clientHeight
  return Math.round(Math.max(-scroller.scrollTop, Math.min(max - scroller.scrollTop, by)))
}

/** Scrolls the menu until the control is properly in view. */
export const reveal = (element: HTMLElement): void => {
  const by = missingScroll(element)
  if (by !== 0) scrollerOf(element)?.scrollBy({ top: by, behavior: 'smooth' })
}
