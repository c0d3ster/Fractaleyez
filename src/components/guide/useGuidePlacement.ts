import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { bubbleWidth, centeredBubbleWidth, isOnScreen, placeAtCenter, type Placement, placeOnDesktop, placeOnPhone, type Rect, samePlacement, type Size } from './placement'

const OPEN_SHEET = '.bottom-sheet[data-bottom-sheet=\'open\']'
const DOCK = '.mobile-bar'
const PHONE_OBSTACLES = '.mobile-badge, [data-gesture-readout], .people-status, [data-sound-hint=\'text\']'
/** The attributes that say the dock or a sheet moved, or that a target came or went. */
const WATCHED_ATTRIBUTES = ['data-bottom-sheet', 'data-mobile-bar', 'data-tour']

const toRect = ({ left, top, right, bottom }: DOMRect): Rect => ({ left, top, right, bottom })

/** What can be seen (a keyboard covers part of the page), without the safe areas, which are the layer's padding. */
const readViewport = (layer: HTMLElement): Rect => {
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

/** Where a fixed element rests: offsetTop leaves out transforms, so it is right from the first frame of a slide, or with the dock slid away. */
const restingTop = (selector: string): number | null => document.querySelector<HTMLElement>(selector)?.offsetTop ?? null

/** The bubble's height at this width with nothing capping it: what the cap or the screen cuts off is what its line scrolls. */
const readBubbleHeight = (bubble: HTMLElement, width: number): number => {
  bubble.style.width = `${width}px`
  const line = bubble.querySelector('.speech-bubble__line')
  // Lifting the cap to measure would lose the line's scroll position.
  return bubble.offsetHeight + (line ? line.scrollHeight - line.clientHeight : 0)
}

const findTarget = (target: string | undefined, viewport: Rect): Rect | null => {
  if (!target) return null
  const rects = Array.from(document.querySelectorAll(`[data-tour="${CSS.escape(target)}"]`), (element) => toRect(element.getBoundingClientRect()))
  return rects.find((rect) => isOnScreen(rect, viewport)) ?? null
}

type GuidePlacementInput = {
  layerRef: React.RefObject<HTMLElement>
  bubbleRef: React.RefObject<HTMLElement>
  eye: Size
  target: string | undefined
  phone: boolean
  centered: boolean
  hasBubble: boolean
}

export type GuidePlacement = { placement: Placement; bubbleWidth: number }

/**
 * Measures the page and places the guide, again whenever something it depends on moves: the window, the visual viewport, a scroll
 * (the sidebar's), the dock or a sheet, a target that mounts late, a slide that ends, or the bubble's own size. Null until the first measure.
 */
export const useGuidePlacement = ({ layerRef, bubbleRef, eye: { width, height }, target, phone, centered, hasBubble }: GuidePlacementInput): GuidePlacement | null => {
  const [placed, setPlaced] = useState<GuidePlacement | null>(null)

  const place = (viewport: Rect, bubble: Size | null): Placement => {
    const eye = { width, height }
    if (centered) return placeAtCenter({ viewport, eye, bubble })
    if (!phone) return placeOnDesktop({ viewport, eye, bubble, target: findTarget(target, viewport) })
    return placeOnPhone({
      viewport,
      eye,
      bubble,
      sheetTop: restingTop(OPEN_SHEET),
      dockTop: restingTop(DOCK),
      obstacles: Array.from(document.querySelectorAll(PHONE_OBSTACLES), (element) => toRect(element.getBoundingClientRect())),
    })
  }

  const measure = (): void => {
    const layer = layerRef.current
    if (!layer) return
    const viewport = readViewport(layer)
    const bubbleElement = bubbleRef.current
    const nextWidth = centered ? centeredBubbleWidth(viewport) : bubbleWidth(viewport, width, phone)
    const bubble = hasBubble && bubbleElement ? { width: nextWidth, height: readBubbleHeight(bubbleElement, nextWidth) } : null
    const placement = place(viewport, bubble)
    setPlaced((last) => last && last.bubbleWidth === nextWidth && samePlacement(last.placement, placement) ? last : { placement, bubbleWidth: nextWidth })
  }

  const measureRef = useRef(measure)
  useLayoutEffect(() => {
    measureRef.current = measure
  })
  useLayoutEffect(() => measureRef.current(), [width, height, target, phone, centered, hasBubble])

  useEffect(() => {
    let request: number | null = null
    // However many things moved, one measure a frame.
    const queue = (): void => {
      request ??= requestAnimationFrame(() => {
        request = null
        measureRef.current()
      })
    }
    const passive = { capture: true, passive: true }
    window.addEventListener('resize', queue)
    window.visualViewport?.addEventListener('resize', queue)
    window.visualViewport?.addEventListener('scroll', queue)
    document.addEventListener('scroll', queue, passive)
    document.addEventListener('transitionend', queue, passive)
    document.addEventListener('animationend', queue, passive)
    const mutations = new MutationObserver(queue)
    mutations.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: WATCHED_ATTRIBUTES })
    const sizes = new ResizeObserver(queue)
    if (bubbleRef.current) sizes.observe(bubbleRef.current)
    return () => {
      if (request !== null) cancelAnimationFrame(request)
      window.removeEventListener('resize', queue)
      window.visualViewport?.removeEventListener('resize', queue)
      window.visualViewport?.removeEventListener('scroll', queue)
      document.removeEventListener('scroll', queue, passive)
      document.removeEventListener('transitionend', queue, passive)
      document.removeEventListener('animationend', queue, passive)
      mutations.disconnect()
      sizes.disconnect()
    }
  }, [bubbleRef, hasBubble])

  return placed
}
