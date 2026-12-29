import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { bubbleWidth, centeredBubbleWidth, placeAtCenter, type Placement, placeOnDesktop, placeOnPhone, type Rect, samePlacement, type Size } from './placement'
import { besideMenu, findTarget, readViewport, toRect } from './pageRects'
import { usePageMoves } from './usePageMoves'

const OPEN_SHEET = '.bottom-sheet[data-bottom-sheet=\'open\']'
const DOCK = '.mobile-bar'
const PHONE_OBSTACLES = '.mobile-badge, [data-gesture-readout], .people-status, [data-sound-hint=\'text\']'
/** Where a fixed element rests: offsetTop leaves out transforms, so it is right from the first frame of a slide, or with the dock slid away. */
const restingTop = (selector: string): number | null => document.querySelector<HTMLElement>(selector)?.offsetTop ?? null

/** The bubble's height at this width with nothing capping it: what the cap or the screen cuts off is what its line scrolls. */
const readBubbleHeight = (bubble: HTMLElement, width: number): number => {
  bubble.style.width = `${width}px`
  const line = bubble.querySelector('.speech-bubble__line')
  // Lifting the cap to measure would lose the line's scroll position.
  return bubble.offsetHeight + (line ? line.scrollHeight - line.clientHeight : 0)
}

/** What the eye goes beside, with the rest of the sidebar's width, so it doesn't cover the controls next to it. */
const targetRect = (target: string | undefined, viewport: Rect): Rect | null => {
  const found = target === undefined ? null : findTarget(target, viewport)
  return found && besideMenu(found)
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
    if (!phone) return placeOnDesktop({ viewport, eye, bubble, target: targetRect(target, viewport) })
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

  usePageMoves(measureRef)
  useEffect(() => {
    if (!bubbleRef.current) return undefined
    const sizes = new ResizeObserver(() => requestAnimationFrame(() => measureRef.current()))
    sizes.observe(bubbleRef.current)
    return () => sizes.disconnect()
  }, [bubbleRef, hasBubble])

  return placed
}
