import { describe, expect, it } from 'vitest'

import type { ScreenPoint } from '../../input/logoDragGeometry'
import { bowOutPose, bowOutTarget, DRIFT_MS, followTarget, SHRINK_MS } from './bowOut'

const screen = { width: 1000, height: 500 }
const square = (x: number, y: number): ScreenPoint[] => [{ x: x - 0.1, y: y - 0.1 }, { x: x + 0.1, y: y - 0.1 }, { x: x + 0.1, y: y + 0.1 }, { x: x - 0.1, y: y + 0.1 }]

describe('bowOutTarget', () => {
  it('is the middle of the logo\'s outline', () => {
    const { x, y } = bowOutTarget(square(0.3, 0.8), screen)
    expect(x).toBeCloseTo(300)
    expect(y).toBeCloseTo(400)
  })

  it('is not pulled to where the outline has more corners', () => {
    const { x } = bowOutTarget([...square(0.3, 0.8), { x: 0.4, y: 0.75 }, { x: 0.4, y: 0.85 }], screen)
    expect(x).toBeCloseTo(300)
  })

  it('is the middle of the screen without a logo', () => {
    expect(bowOutTarget(null, screen)).toEqual({ x: 500, y: 250 })
    expect(bowOutTarget([], screen)).toEqual({ x: 500, y: 250 })
  })
})

describe('followTarget', () => {
  it('follows the logo, and keeps to its last place while it is gone', () => {
    let outline: ScreenPoint[] | null = square(0.3, 0.5)
    const read = followTarget(() => outline, () => screen)
    expect(read().x).toBeCloseTo(300)
    outline = square(0.4, 0.5)
    expect(read().x).toBeCloseTo(400)
    outline = null
    expect(read().x).toBeCloseTo(400)
  })

  it('stays with the middle of the screen when a logo only comes in on the way', () => {
    let outline: ScreenPoint[] | null = null
    const read = followTarget(() => outline, () => screen)
    outline = square(0.3, 0.5)
    expect(read()).toEqual({ x: 500, y: 250 })
  })
})

describe('bowOutPose', () => {
  const spot = { x: 100, y: 400, width: 56 }
  const target = { x: 500, y: 200 }

  it('starts at its own place and is over the logo, full size, once it is shut', () => {
    const { x, y, scale } = bowOutPose(0, spot, target)
    expect(Math.hypot(x, y)).toBe(0)
    expect(scale).toBe(1)
    expect(bowOutPose(DRIFT_MS / 2, spot, target)).toMatchObject({ x: 200, y: -100, scale: 1 })
    expect(bowOutPose(DRIFT_MS, spot, target)).toMatchObject({ x: 400, y: -200, scale: 1 })
  })

  it('then shrinks to nothing there', () => {
    expect(bowOutPose(DRIFT_MS + SHRINK_MS / 2, spot, target)).toMatchObject({ x: 400, y: -200, scale: 0.5 })
    expect(bowOutPose(DRIFT_MS + SHRINK_MS + 500, spot, target)).toMatchObject({ x: 400, y: -200, scale: 0 })
  })
})
