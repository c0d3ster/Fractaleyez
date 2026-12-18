import { type RefObject, useLayoutEffect, useState } from 'react'

import { NO_FADES, sameFades, type ScrollFades, scrollFades } from './scrollFades'

/**
 * The edge fades of a sideways-scrolling row, kept up to date on scroll and on any resize of the row or its items (and again when `watch` changes, for items that come and go). Put the
 * result on a `.scroll-fades` frame around the row as `data-fade-left` and `data-fade-right` (`on` or `off`).
 */
export const useScrollFades = (ref: RefObject<HTMLElement | null>, watch?: unknown): ScrollFades => {
  const [fades, setFades] = useState<ScrollFades>(NO_FADES)

  useLayoutEffect(() => {
    const row = ref.current
    if (!row) return undefined
    const update = (): void => {
      const next = scrollFades(row)
      setFades((prev) => (sameFades(prev, next) ? prev : next))
    }
    update()
    row.addEventListener('scroll', update, { passive: true })
    // The row's own box follows the window; its items' boxes give the content's width.
    // From the row's own window: a pop-out's elements are not observed by the main window's ResizeObserver.
    const Observer = row.ownerDocument.defaultView?.ResizeObserver
    const observer = Observer ? new Observer(update) : null
    if (observer) {
      observer.observe(row)
      Array.from(row.children).forEach((child) => observer.observe(child))
    } else {
      window.addEventListener('resize', update)
    }
    return () => {
      row.removeEventListener('scroll', update)
      observer?.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [ref, watch])

  return fades
}
