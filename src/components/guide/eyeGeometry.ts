// The eye logo (public/fractaleye.png) as shapes, in the image's own 512 by 512 units. Only the almond closes: the circles keep their size
// and place and are clipped by it. The circles and gradients are measured from the image.

/** The part of the image the eye fills, with room for the awakening's overshoot. */
export const EYE_VIEWBOX = '0 90 512 332'
/** The eye's height over its width. */
export const EYE_ASPECT = 332 / 512

export const EYE_INK = '#292929'
export const ALMOND_STROKE = 26

const round = (value: number): number => Math.round(value * 100) / 100

/** The almond at `open`: 0 is a flat line, 1 the logo, a little over 1 wide awake. The outline and the clip are both this path. */
export const almondPath = (open: number): string =>
  `M13 256 Q256 ${round(256 - 246 * open)} 499 256 Q256 ${round(256 + 244 * open)} 13 256 Z`

export type EyeCircle = {
  cx: number
  cy: number
  r: number
  /** The width of its dark ring, drawn half inside and half outside `r`. */
  ring: number
  /** The gradient, from the middle to the ring. */
  inner: string
  outer: string
}

/** The iris, then the spiral's circles, each drawn over the one before. */
export const EYE_CIRCLES: readonly EyeCircle[] = [
  { cx: 256, cy: 256, r: 113, ring: 24, inner: '#ff7f00', outer: '#ff0000' },
  { cx: 258, cy: 222.5, r: 61, ring: 13, inner: '#ffff00', outer: '#ff7f00' },
  { cx: 277.5, cy: 219.5, r: 37.5, ring: 8, inner: '#00ff00', outer: '#ffff00' },
  { cx: 278.5, cy: 232, r: 23, ring: 5, inner: '#0000ff', outer: '#00ff00' },
  { cx: 272, cy: 232.5, r: 14, ring: 3, inner: '#8b00ff', outer: '#0000ff' },
  { cx: 274, cy: 230, r: 8, ring: 2, inner: '#8b00ff', outer: '#8b00ff' },
]
