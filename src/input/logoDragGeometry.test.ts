import { describe, expect, it } from 'vitest'

import { logoConfig } from '../config/logo.config'
import { FULL_BOUNDS } from '../utils/opaqueBounds'
import { convexHull, dragPosition, grabOffset, hitsLogo, isNearPolygon, logoBoxCorners, toClient, toFraction } from './logoDragGeometry'

const RECT = { left: 0, top: 0, width: 1000, height: 500 }

describe('logoBoxCorners', () => {
  it('spans the unit plane for a fully opaque image, one face per depth', () => {
    const corners = logoBoxCorners(FULL_BOUNDS, [-0.5, 0.5])
    expect(corners).toHaveLength(8)
    expect(corners).toContainEqual([-0.5, -0.5, -0.5])
    expect(corners).toContainEqual([0.5, 0.5, 0.5])
  })

  it('shrinks to the opaque bounds, flipping y to the plane\'s y-up space', () => {
    const corners = logoBoxCorners({ left: 0.25, top: 0.1, right: 0.75, bottom: 0.5 }, [0])
    expect(corners).toEqual([[-0.25, 0, 0], [0.25, 0, 0], [-0.25, 0.4, 0], [0.25, 0.4, 0]])
  })
})

describe('convexHull', () => {
  it('drops interior points', () => {
    const hull = convexHull([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: 0.5, y: 0.5 }])
    expect(hull).toHaveLength(4)
    expect(hull).not.toContainEqual({ x: 0.5, y: 0.5 })
  })

  it('outlines the projection of a turned box (two faces offset from each other)', () => {
    const front = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }]
    const back = front.map(({ x, y }) => ({ x: x + 1, y: y + 0.5 }))
    expect(convexHull([...front, ...back])).toHaveLength(6)
  })
})

describe('isNearPolygon', () => {
  const square = convexHull([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }])

  it('is true inside and on the edge', () => {
    expect(isNearPolygon({ x: 5, y: 5 }, square)).toBe(true)
    expect(isNearPolygon({ x: 10, y: 5 }, square)).toBe(true)
  })

  it('is false outside unless within the slack', () => {
    expect(isNearPolygon({ x: 13, y: 5 }, square)).toBe(false)
    expect(isNearPolygon({ x: 13, y: 5 }, square, 4)).toBe(true)
    expect(isNearPolygon({ x: 13, y: 13 }, square, 4)).toBe(false)
  })

  it('handles a rotated (diamond) outline by its sides, not its bounding box', () => {
    const diamond = convexHull([{ x: 5, y: 0 }, { x: 10, y: 5 }, { x: 5, y: 10 }, { x: 0, y: 5 }])
    expect(isNearPolygon({ x: 5, y: 5 }, diamond)).toBe(true)
    expect(isNearPolygon({ x: 1, y: 1 }, diamond)).toBe(false)
  })

  it('is false for an empty outline', () => {
    expect(isNearPolygon({ x: 0, y: 0 }, [], 100)).toBe(false)
  })
})

describe('hitsLogo', () => {
  // A logo centred on the screen, a fifth of its width and height across.
  const outline = [{ x: 0.4, y: 0.4 }, { x: 0.6, y: 0.4 }, { x: 0.6, y: 0.6 }, { x: 0.4, y: 0.6 }]

  it('tests in client pixels', () => {
    expect(hitsLogo({ x: 500, y: 250 }, outline, RECT, 0)).toBe(true)
    expect(hitsLogo({ x: 610, y: 250 }, outline, RECT, 0)).toBe(false)
    expect(hitsLogo({ x: 610, y: 250 }, outline, RECT, 12)).toBe(true)
  })

  it('follows the canvas offset', () => {
    expect(hitsLogo({ x: 500, y: 250 }, outline, { ...RECT, left: 300 }, 0)).toBe(false)
    expect(hitsLogo({ x: 800, y: 250 }, outline, { ...RECT, left: 300 }, 0)).toBe(true)
  })
})

describe('toClient and toFraction', () => {
  it('round-trip', () => {
    const rect = { left: 20, top: 10, width: 800, height: 600 }
    const spot = { x: 0.3, y: 0.7 }
    const back = toFraction(toClient(spot, rect), rect)
    expect(back.x).toBeCloseTo(0.3)
    expect(back.y).toBeCloseTo(0.7)
  })
})

describe('dragPosition', () => {
  it('moves the logo 1:1 with the pointer, keeping the grabbed spot under it', () => {
    const center = { x: 0.5, y: 0.5 }
    const press = toFraction({ x: 540, y: 260 }, RECT)
    const grab = grabOffset(center, press)
    // 100px right and 50px down on a 1000x500 canvas is a tenth of each side.
    const moved = dragPosition(toFraction({ x: 640, y: 310 }, RECT), grab)
    expect(moved.x).toBeCloseTo(0.6)
    expect(moved.y).toBeCloseTo(0.6)
    expect(toClient(moved, RECT).x - toClient(center, RECT).x).toBeCloseTo(100)
  })

  it('stays inside the configured range', () => {
    const moved = dragPosition({ x: 1.4, y: -0.3 }, { x: 0, y: 0 })
    expect(moved).toEqual({ x: logoConfig.positionX_MAX, y: logoConfig.positionY_MIN })
  })
})
