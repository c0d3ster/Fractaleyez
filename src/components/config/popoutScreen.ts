type ScreenBox = { left: number; top: number; width: number; height: number }

const centerDistance = (a: ScreenBox, b: ScreenBox): number =>
  Math.hypot(a.left + a.width / 2 - (b.left + b.width / 2), a.top + a.height / 2 - (b.top + b.height / 2))

// Judged by the center, so a pixel of rounding between scaled screens, or a screen stacked slightly off to one side, doesn't matter.
const isLeftOf = (screen: ScreenBox, current: ScreenBox): boolean => screen.left + screen.width / 2 < current.left

/**
 * The screen the config popout opens on: the nearest one to the left of `current` (the screen the visualizer is on), or the nearest
 * of the others when nothing is to its left. Left comes first because center distance alone favors small screens: a TV at 300%
 * scaling on the right measured closer than the laptop on the left. A tie goes to the screen listed first.
 */
export const pickPopoutScreen = <T extends ScreenBox>(current: T, screens: readonly T[]): T | undefined => {
  const others = screens.filter((screen) => screen !== current)
  const toTheLeft = others.filter((screen) => isLeftOf(screen, current))
  return (toTheLeft.length > 0 ? toTheLeft : others).reduce<T | undefined>(
    (nearest, screen) => (nearest === undefined || centerDistance(current, screen) < centerDistance(current, nearest) ? screen : nearest),
    undefined,
  )
}
