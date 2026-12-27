import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { bodyLean } from './body-lean'
import { DrawnPerson, drawPerson, GRID } from './drawn-person'
import { HeadTracker } from './head-tracker'
import { unpackOutlines } from './outline-file'

const ASPECT = 16 / 9
const DEGREE = Math.PI / 180
const ALONE: DrawnPerson = { x: 0.9, y: 0.9, head: 0.06 }

const leanOf = (person: DrawnPerson, aspect = ASPECT): number => (bodyLean(drawPerson(person, aspect).cells, aspect) ?? NaN) / DEGREE

describe('bodyLean', () => {
  it.each([0, 10, -10, 20, -20, 30])('leans the way the person does, at %i degrees or a little less', (degrees) => {
    const lean = leanOf({ ...ALONE, lean: degrees * DEGREE })
    expect(Math.abs(lean)).toBeLessThanOrEqual(Math.abs(degrees) + 0.5)
    expect(Math.abs(lean)).toBeGreaterThanOrEqual(0.85 * Math.abs(degrees) - 0.5)
    expect(degrees * lean).toBeGreaterThanOrEqual(0)
  })

  it('measures on the screen, not in the stretched mask', () => {
    const person = { x: 0.5, y: 0.9, head: 0.06, lean: 15 * DEGREE }
    expect(Math.abs(leanOf(person, 1) - leanOf(person))).toBeLessThan(1)
  })

  it('is pulled a little by one raised arm, up close too', () => {
    expect(Math.abs(leanOf({ ...ALONE, raised: ['right'] }))).toBeLessThan(8)
    expect(Math.abs(leanOf({ x: 0.9, y: 1.5, head: 0.16, raised: ['right'] }))).toBeLessThan(13)
  })

  it('says nothing about an empty grid', () => {
    expect(bodyLean({ data: new Uint8Array(GRID * GRID), width: GRID, height: GRID }, ASPECT)).toBeNull()
  })
})

describe('the lean on the shuffling clip, where she leans and the camera tilts', () => {
  it('stays with her body and never swings fast', async () => {
    const outlines = await unpackOutlines(new Uint8Array(readFileSync('public/clip-outlines/shuffling.outlines')))
    const tracker = new HeadTracker()
    const frameMs = 1000 / outlines.fps
    const shown: number[] = []
    const read: number[] = []
    for (let frame = 0; frame < outlines.frameCount; frame++) {
      const { people } = outlines.at(frame / outlines.fps)
      tracker.step(people, ASPECT, frame * frameMs)
      shown.push(tracker.ease(frameMs).lean / DEGREE)
      const [largest] = people
      read.push(((largest && bodyLean(largest.cells, ASPECT)) ?? 0) / DEGREE)
    }
    const speeds = shown.slice(1).map((lean, index) => (Math.abs(lean - (shown[index] ?? 0)) * 1000) / frameMs)
    // The line from her chest to her head, which Lean followed before, swung at up to 490 degrees a second.
    expect(Math.max(...speeds)).toBeLessThan(60)
    const off = Math.sqrt(shown.reduce((sum, lean, index) => sum + (lean - (read[index] ?? 0)) ** 2, 0) / shown.length)
    expect(off).toBeLessThan(9)
    // She leans both ways, so it has to as well.
    expect(Math.max(...shown)).toBeGreaterThan(18)
    expect(Math.min(...shown)).toBeLessThan(-18)
  })
})
