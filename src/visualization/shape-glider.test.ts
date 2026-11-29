import { describe, expect, it } from 'vitest'
import { ShapeGlider } from './shape-glider'

// A stretch around 0.5 where the glide may only move at a tenth of its pace.
const pace = (position: number): number => (Math.abs(position - 0.5) < 0.05 ? 0.1 : 1)

// Seconds spent inside the slow stretch while gliding from 0 to 1 at the given frame time.
const timeInSlowStretch = (dt: number): number => {
  const glider = new ShapeGlider()
  glider.reset(0)
  let inside = 0
  for (let t = 0; t < 20 && glider.position < 1; t += dt) {
    glider.step(1, 1, dt, pace)
    if (Math.abs(glider.position - 0.5) < 0.05) inside += dt
  }
  return inside
}

describe('ShapeGlider pace', () => {
  it('slows through a paced stretch', () => {
    expect(timeInSlowStretch(1 / 60)).toBeGreaterThan(0.8)
  })

  it('takes about as long through it at 5 fps as at 60 fps, instead of jumping over it in long frames', () => {
    expect(timeInSlowStretch(1 / 5)).toBeGreaterThan(timeInSlowStretch(1 / 60) * 0.75)
  })
})
