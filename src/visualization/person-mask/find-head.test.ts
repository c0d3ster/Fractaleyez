import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { DrawnPerson, drawPerson, headOfDrawn } from './drawn-person'
import { findHead } from './find-head'
import { HeadTracker } from './head-tracker'
import { unpackOutlines } from './outline-file'

const ASPECT = 16 / 9
const WHOLE: DrawnPerson = { x: 0.9, y: 0.9, head: 0.06 }
const WAIST_UP: DrawnPerson = { x: 0.9, y: 1.15, head: 0.1 }
const AT_A_DESK: DrawnPerson = { x: 0.9, y: 1.5, head: 0.14 }

/** How far the found head is from the drawn one, in half head widths. */
const offBy = (person: DrawnPerson): number => {
  const head = findHead(drawPerson(person, ASPECT).cells, ASPECT)
  const want = headOfDrawn(person, ASPECT)
  return head ? Math.hypot((head.x - want.x) * ASPECT, head.y - want.y) / person.head : Infinity
}

// Where her head is in frames of the shuffling clip, from a pose model (MediaPipe Pose): the frame, and shares of its width and height.
const SHUFFLING_HEADS: readonly (readonly [number, number, number])[] = [
  [10, 0.52, 0.273],
  [40, 0.482, 0.217],
  [70, 0.495, 0.243],
  [100, 0.55, 0.235],
  [130, 0.489, 0.173],
  [160, 0.53, 0.119],
  [190, 0.532, 0.187],
  [220, 0.415, 0.246],
  [250, 0.343, 0.25],
  [280, 0.345, 0.255],
  [310, 0.397, 0.218],
  [340, 0.439, 0.147],
  [370, 0.526, 0.238],
  [400, 0.433, 0.228],
  [430, 0.335, 0.282],
  [460, 0.504, 0.127],
  [490, 0.542, 0.243],
  [520, 0.41, 0.183],
  [550, 0.41, 0.151],
]

describe('findHead with no neck to go by', () => {
  describe.each([['the whole person', WHOLE], ['from the waist up', WAIST_UP], ['at a desk', AT_A_DESK]])('%s', (_, person) => {
    it.each([
      ['shoulders up', { shrugged: true }],
      ['shoulders up, leaning', { shrugged: true, lean: 0.25 }],
      ['shoulders up, leaning the other way', { shrugged: true, lean: -0.25 }],
      ['shoulders up and an arm raised', { shrugged: true, raised: ['left'] }],
      ['shoulders up and both arms raised', { shrugged: true, raised: ['left', 'right'] }],
    ] as const)('stays on the head with %s', (__, pose) => {
      expect(offBy({ ...person, ...pose })).toBeLessThan(0.5)
    })
  })
})

describe('the head on the shuffling clip: big hair, a loose shirt, turns and arms everywhere', () => {
  it('is where a pose model finds it, keeps its size and never darts off', async () => {
    const outlines = await unpackOutlines(new Uint8Array(readFileSync('public/clip-outlines/shuffling.outlines')))
    const tracker = new HeadTracker()
    const frameMs = 1000 / outlines.fps
    const poses = Array.from({ length: outlines.frameCount }, (_, frame) => {
      tracker.step(outlines.at(frame / outlines.fps).people, ASPECT, frame * frameMs)
      return tracker.ease(frameMs)
    })
    SHUFFLING_HEADS.forEach(([frame, x, y]) => {
      const head = poses[frame]?.head
      expect(Math.hypot(((head?.x ?? 9) - x) * ASPECT, (head?.y ?? 9) - y), `frame ${frame}`).toBeLessThan(0.1)
    })
    const widths = poses.map(({ head }) => head?.width ?? 0)
    // It swelled from 0.02 to 0.58 when the head was all that was over the neck.
    expect(Math.max(...widths) / Math.min(...widths)).toBeLessThan(1.7)
    const speeds = poses.slice(1).map(({ calm }, index) => {
      const before = poses[index]?.calm
      return calm && before ? (Math.hypot((calm.x - before.x) * ASPECT, calm.y - before.y) * 1000) / frameMs : 0
    })
    // Frame heights a second. The far end of the tunnel darted at up to 7.
    expect(Math.max(...speeds)).toBeLessThan(1.2)
  })
})
