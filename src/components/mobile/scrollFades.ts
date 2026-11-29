// Which edges of a sideways-scrolling row have more content past them, for the fades that say so. Pure, so any sideways row
// (the menu's tab pills, a layer page's segments, the palette tiles) can share it through `useScrollFades`.

/** The width of an edge fade, in px. `.scroll-fades` draws it at this width, and an item scrolled into view keeps this much room. */
export const SCROLL_FADE_PX = 32

/** Rounding slack: a scrollLeft within this of an end counts as at that end (high-DPI scroll positions are fractional). */
export const SCROLL_EDGE_SLACK_PX = 1

export type ScrollExtent = { scrollLeft: number; scrollWidth: number; clientWidth: number }

export type ScrollFades = { left: boolean; right: boolean }

export const NO_FADES: ScrollFades = { left: false, right: false }

/** A fade on each edge that has more of the row beyond it; none on a row that fits. */
export const scrollFades = ({ scrollLeft, scrollWidth, clientWidth }: ScrollExtent, slack = SCROLL_EDGE_SLACK_PX): ScrollFades => ({
  left: scrollLeft > slack,
  right: scrollLeft + clientWidth < scrollWidth - slack,
})

export const sameFades = (a: ScrollFades, b: ScrollFades): boolean => a.left === b.left && a.right === b.right
