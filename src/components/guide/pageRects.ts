import { isOnScreen, type Rect } from './placement'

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

export type FoundTarget = { element: HTMLElement; rect: Rect }

/** The part of an element that isn't scrolled away or folded in under something around it. */
const shownRect = (element: HTMLElement): Rect => {
  let rect = toRect(element.getBoundingClientRect())
  for (let around = element.parentElement; around && around !== document.body; around = around.parentElement) {
    if (getComputedStyle(around).overflowY !== 'visible') rect = clipTo(rect, toRect(around.getBoundingClientRect()))
  }
  return rect
}

export const targetElements = (target: string): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${CSS.escape(target)}"]`))

/** The control with that `data-tour` name that can be seen, or null. */
export const findTarget = (target: string, viewport: Rect): FoundTarget | null => {
  for (const element of targetElements(target)) {
    const rect = shownRect(element)
    if (rect.right > rect.left && rect.bottom > rect.top && isOnScreen(rect, viewport)) return { element, rect }
  }
  return null
}

/** The target's rect, out to the edge of the sidebar when it is in there. */
export const besideMenu = ({ element, rect }: FoundTarget): Rect => {
  const sidebar = element.closest('.sidebar-content')
  return sidebar ? { ...rect, right: Math.max(rect.right, sidebar.getBoundingClientRect().right) } : rect
}
