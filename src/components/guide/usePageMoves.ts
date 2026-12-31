import { useEffect } from 'react'

/** The attributes that say the dock, a sheet or the sidebar moved, or that a target came or went. */
const WATCHED_ATTRIBUTES = ['data-bottom-sheet', 'data-mobile-bar', 'data-tour', 'hidden']
/** A config section that folds or opens moves what is under it, and only its class says so. */
const FOLDING = 'category-content'

/**
 * Runs `measureRef.current`, at most once a frame, whenever something on the page may have moved: the window, the visual viewport, a scroll
 * (the sidebar's), the dock or a sheet, a section folding, a target that mounts late, or a slide that ends.
 */
export const usePageMoves = (measureRef: React.RefObject<() => void>, isActive = true): void => {
  useEffect(() => {
    if (!isActive) return undefined
    let request: number | null = null
    const queue = (): void => {
      request ??= requestAnimationFrame(() => {
        request = null
        measureRef.current?.()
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
    // Classes change all the time (the beat's flashes), so only a section's counts.
    const folds = new MutationObserver((records) => {
      if (records.some(({ target }) => target instanceof Element && target.classList.contains(FOLDING))) queue()
    })
    folds.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] })
    return () => {
      if (request !== null) cancelAnimationFrame(request)
      window.removeEventListener('resize', queue)
      window.visualViewport?.removeEventListener('resize', queue)
      window.visualViewport?.removeEventListener('scroll', queue)
      document.removeEventListener('scroll', queue, passive)
      document.removeEventListener('transitionend', queue, passive)
      document.removeEventListener('animationend', queue, passive)
      mutations.disconnect()
      folds.disconnect()
    }
  }, [measureRef, isActive])
}
