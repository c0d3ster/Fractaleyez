import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import type { CameraFrame } from './person-mask-source'
import { FakePersonMask } from './fake-person-mask'
import { findHead } from './find-head'

const makeFrame = (): CameraFrame => ({ data: new Uint8ClampedArray(4), width: 1, height: 1, colorSpace: 'srgb' })

/** The mask at a spot in the camera frame, given as shares of its width and height from the top left. */
const maskAt = (source: FakePersonMask, x: number, y: number): number => {
  const mask = source.getLatest()?.mask
  if (!(mask instanceof THREE.DataTexture)) throw new Error('No mask')
  const { data, width, height } = mask.image
  return (data?.[Math.floor(y * height) * width + Math.floor(x * width)] ?? 0) / 255
}

describe('FakePersonMask', () => {
  it('hands back the frame it was given with its mask', () => {
    const source = new FakePersonMask()
    const [first, second] = [makeFrame(), makeFrame()]
    source.update(first, 16)
    expect(source.getLatest()?.frame).toBe(first)
    source.update(second, 16)
    expect(source.getLatest()?.frame).toBe(second)
  })

  it('has no mask without a camera frame, before one and after', () => {
    const source = new FakePersonMask()
    expect(source.getLatest()).toBeNull()
    source.update(makeFrame(), 16)
    source.update(null, 16)
    expect(source.getLatest()).toBeNull()
  })

  it('stands upright, first row at the top: nothing above the head, a wide body at the bottom', () => {
    const source = new FakePersonMask()
    source.update(makeFrame(), 0)
    expect(maskAt(source, 0.5, 0.05)).toBe(0)
    expect(maskAt(source, 0.5, 0.3)).toBe(1)
    expect(maskAt(source, 0.5, 0.95)).toBe(1)
    expect([maskAt(source, 0.6, 0.3), maskAt(source, 0.6, 0.95)]).toEqual([0, 1])
  })

  it('walks by the time passed, not by the number of frames', () => {
    const [oneStep, manySteps] = [new FakePersonMask(), new FakePersonMask()]
    oneStep.update(makeFrame(), 2000)
    for (let i = 0; i < 20; i++) manySteps.update(makeFrame(), 100)
    const row = (source: FakePersonMask): number[] => Array.from({ length: 20 }, (_, i) => maskAt(source, i / 20, 0.9))
    expect(row(oneStep)).toEqual(row(manySteps))
    // A quarter of the way through its walk it is at the right of the camera frame, and has left the middle.
    expect([maskAt(oneStep, 0.75, 0.3), maskAt(oneStep, 0.5, 0.3)]).toEqual([1, 0])
  })
})

describe('the fake person on their own', () => {
  it('is the one person of the mask, in a box around the outline', () => {
    const source = new FakePersonMask()
    source.update(makeFrame(), 0)
    const latest = source.getLatest()
    expect(latest?.people).toHaveLength(1)
    const [person] = latest?.people ?? []
    expect(person?.cells).toBe(latest?.cells)
    const [left, top, right, bottom] = person?.box ?? [0, 0, 0, 0]
    // Around the middle of the frame, from above the head to the bottom edge.
    expect((left + right) / 2).toBeCloseTo(0.5, 5)
    expect(right - left).toBeGreaterThan(0.25)
    expect(right - left).toBeLessThan(0.35)
    expect(top).toBeGreaterThan(0.1)
    expect(top).toBeLessThan(0.2)
    expect(bottom).toBe(1)
    expect(maskAt(source, (left + right) / 2, top - 0.02)).toBe(0)
    expect(maskAt(source, left - 0.02, 0.9)).toBe(0)
    expect(maskAt(source, left + 0.04, 0.95)).toBe(1)
  })

  it('sways as it walks, so there is a head and a lean to follow, and stands upright at the start and at each end', () => {
    const tiltAt = (elapsedMs: number): number => {
      const source = new FakePersonMask()
      source.update(makeFrame(), elapsedMs)
      const [person] = source.getLatest()?.people ?? []
      if (!person) throw new Error('No person')
      return findHead(person.cells, 128 / 72)?.tilt ?? 99
    }
    // The walk takes 8 s there and back, and the sway goes once each way in 4 s.
    expect(Math.abs(tiltAt(0))).toBeLessThan(0.02)
    expect(tiltAt(1000)).toBeGreaterThan(0.1)
    expect(Math.abs(tiltAt(2000))).toBeLessThan(0.02)
    expect(Math.abs(tiltAt(3000) + tiltAt(1000))).toBeLessThan(0.02)
  })
})
