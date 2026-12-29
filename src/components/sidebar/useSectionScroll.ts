import { useCallback, useEffect, useRef } from 'react'

import type { SidebarSection } from './sidebarBus'

/** How long to look for a section that isn't there yet: the config controls load and mount the first time the sidebar opens. */
const FIND_MS = 5000

/** Brings a section of the sidebar to the top of `scrollRef`, as soon as it is mounted. */
export const useSectionScroll = (scrollRef: React.RefObject<HTMLElement>): ((section: SidebarSection) => void) => {
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  return useCallback((section: SidebarSection): void => {
    cancelAnimationFrame(frame.current)
    const until = performance.now() + FIND_MS
    const find = (): void => {
      const scroller = scrollRef.current
      if (section === 'presets') {
        scroller?.scrollTo({ top: 0, behavior: 'smooth' })
        return
      }
      const entry = scroller?.querySelector<HTMLElement>(section === 'layers' ? '.layer-list' : `[data-config-entry="${section}"]`)
      // One without boxes is behind the list of layers to add.
      if (!scroller || !entry || entry.getClientRects().length === 0) {
        if (performance.now() < until) frame.current = requestAnimationFrame(find)
        return
      }
      const top = scroller.scrollTop + entry.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      scroller.scrollTo({ top, behavior: 'smooth' })
    }
    // From the next frame, when the section that was open has folded.
    frame.current = requestAnimationFrame(find)
  }, [scrollRef])
}
