// Pure geometry for dragging the logo on the visual (logoDrag.ts): where the logo is on screen, whether a press lands on it, and
// where a drag puts it. Positions on the screen are 0..1 fractions of the canvas (y down), the space the Logo Pad's positionX and
// positionY are in, or client pixels where a slack in pixels is needed.

import { moveLogo } from '../components/config/logoPadGeometry'
import type { Bounds } from '../utils/opaqueBounds'

export type ScreenPoint = { x: number; y: number }
export type ScreenRect = { left: number; top: number; width: number; height: number }
export type BoxCorner = [x: number, y: number, z: number]

/**
 * The corners of the box around the visible part of the logo, in the unit plane's own space (x and y in -0.5..0.5 with y up, the
 * faces at the given `depths` on z). `bounds` is the opaque part of the image as 0..1 fractions of it, y down.
 */
export const logoBoxCorners = (bounds: Bounds, depths: readonly number[]): BoxCorner[] => {
  const xs = [bounds.left - 0.5, bounds.right - 0.5]
  const ys = [0.5 - bounds.bottom, 0.5 - bounds.top]
  return depths.flatMap((z) => ys.flatMap((y) => xs.map((x): BoxCorner => [x, y, z])))
}

const cross = (o: ScreenPoint, a: ScreenPoint, b: ScreenPoint): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

/** The convex hull of `points`, counter-clockwise in a y-up frame (clockwise on screen), without repeated or collinear points. */
export const convexHull = (points: readonly ScreenPoint[]): ScreenPoint[] => {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  if (sorted.length <= 2) return sorted
  const half = (list: readonly ScreenPoint[]): ScreenPoint[] => list.reduce<ScreenPoint[]>((chain, point) => {
    while (chain.length >= 2 && cross(chain[chain.length - 2]!, chain[chain.length - 1]!, point) <= 0) chain.pop()
    chain.push(point)
    return chain
  }, [])
  const lower = half(sorted)
  const upper = half([...sorted].reverse())
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}

const segmentDistance = (point: ScreenPoint, a: ScreenPoint, b: ScreenPoint): number => {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lengthSq = dx * dx + dy * dy
  const t = lengthSq > 0 ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq)) : 0
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy))
}

/** Whether `point` is inside the convex `polygon` (as `convexHull` orders it) or within `slack` of its edge, all in the same units. */
export const isNearPolygon = (point: ScreenPoint, polygon: readonly ScreenPoint[], slack = 0): boolean => {
  if (polygon.length === 0) return false
  const edges = polygon.map((from, i): [ScreenPoint, ScreenPoint] => [from, polygon[(i + 1) % polygon.length]!])
  const inside = polygon.length >= 3 && edges.every(([from, to]) => cross(from, to, point) >= 0)
  return inside || edges.some(([from, to]) => segmentDistance(point, from, to) <= slack)
}

/** A spot on the canvas, as fractions of it, in client pixels. */
export const toClient = ({ x, y }: ScreenPoint, rect: ScreenRect): ScreenPoint => ({ x: rect.left + x * rect.width, y: rect.top + y * rect.height })

/** A client pixel position as fractions of the canvas. */
export const toFraction = (client: ScreenPoint, rect: ScreenRect): ScreenPoint => ({
  x: rect.width > 0 ? (client.x - rect.left) / rect.width : 0,
  y: rect.height > 0 ? (client.y - rect.top) / rect.height : 0,
})

/** Whether a press at `client` (pixels) lands on the logo whose drawn corners are `outline` (fractions of the canvas), allowing `slackPx`. */
export const hitsLogo = (client: ScreenPoint, outline: readonly ScreenPoint[], rect: ScreenRect, slackPx: number): boolean =>
  isNearPolygon(client, convexHull(outline.map((corner) => toClient(corner, rect))), slackPx)

/** What a press keeps under the pointer: the logo's center (positionX, positionY) minus the pointer, as fractions of the canvas. */
export const grabOffset = (center: ScreenPoint, pointer: ScreenPoint): ScreenPoint => ({ x: center.x - pointer.x, y: center.y - pointer.y })

/**
 * The logo's position (positionX, positionY) for the pointer at `pointer` (fractions of the canvas) held at `grab`. The logo layer
 * puts its center at those fractions of the view, so the logo follows the pointer 1:1; limited to the configured range, as the pad is.
 */
export const dragPosition = (pointer: ScreenPoint, grab: ScreenPoint): ScreenPoint => moveLogo(pointer, grab)
