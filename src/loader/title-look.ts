const SHARP_AT = 0.5
const BRIGHT_AT = 0.55
const START_BLUR_PX = 24
const START_OPACITY = 0.05
const START_SPREAD_EM = 1.1
const START_GROWTH = 0.6

export type LetterLook = { offsetEm: number; scale: number; blurPx: number; opacity: number }

const easeOut = (t: number): number => 1 - (1 - Math.min(1, t)) ** 3

/** How long the landing's title takes to come into focus, whatever the loading behind it does. */
export const TITLE_MS = 2800
const KEYFRAMES = 28

/**
 * How a letter of the title looks at a point of the loading (0 to 1): it starts large, dim, blurred and past the edges, and zooms into focus.
 * It is sharp and bright from about halfway, and the letters keep drawing together to the end, so the title is the progress bar.
 */
export const letterLook = (progress: number, index: number, count: number): LetterLook => {
  const spread = (1 - progress) ** 2.2
  return {
    offsetEm: (index - (count - 1) / 2) * spread * START_SPREAD_EM,
    scale: 1 + spread * START_GROWTH,
    blurPx: (1 - easeOut(progress / SHARP_AT)) * START_BLUR_PX,
    opacity: START_OPACITY + (1 - START_OPACITY) * easeOut(progress / BRIGHT_AT),
  }
}

/**
 * The same as keyframes, for an animation the browser runs by itself: the title keeps moving while the main thread is busy building the
 * visual behind it. `isStill` only brightens it.
 */
export const letterKeyframes = (index: number, count: number, isStill: boolean): Keyframe[] =>
  Array.from({ length: KEYFRAMES + 1 }, (_, step) => {
    const { offsetEm, scale, blurPx, opacity } = letterLook(step / KEYFRAMES, index, count)
    return isStill ? { opacity } : { opacity, transform: `translateX(${offsetEm}em) scale(${scale})`, filter: `blur(${blurPx}px)` }
  })
