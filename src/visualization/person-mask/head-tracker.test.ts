import { describe, expect, it } from 'vitest'

import { DrawnPerson, drawPerson, headOfDrawn } from './drawn-person'
import { findHead } from './find-head'
import { Head, HeadTracker, JUMP_MS, LARGER_MS, LARGER_RATIO, LOST_MS, TILT_HOLD_MS, areaOf } from './head-tracker'

const ASPECT = 16 / 9
// Masks come about this often.
const MASK_MS = 50
// How close a head has to be found, in frame heights: a cell is 0.013 tall and 0.023 wide here, and a head is 0.12 wide.
const CLOSE = 0.02
const DEGREE = Math.PI / 180

const ALONE: DrawnPerson = { x: 0.9, y: 0.9, head: 0.06 }

/** How far a found head is from a drawn person's, in frame heights. */
const off = (head: Pick<Head, 'x' | 'y'> | null, person: DrawnPerson, aspect = ASPECT): number => {
  if (!head) return Infinity
  const want = headOfDrawn(person, aspect)
  return Math.hypot((head.x - want.x) * aspect, head.y - want.y)
}

/** Runs a tracker over masks of the people each step draws, and returns the head it shows after each. */
const track = (tracker: HeadTracker, steps: readonly (readonly DrawnPerson[])[], startAt = 0): (Head | null)[] => steps.map((people, index) => {
  tracker.step(people.map((person) => drawPerson(person, ASPECT)), ASPECT, startAt + index * MASK_MS)
  // Long enough for the light easing to arrive, so what is compared is where it settles.
  const { head, presence } = tracker.ease(1000)
  return presence > 0.5 ? head : null
})

const times = <T>(count: number, value: T): T[] => Array.from({ length: count }, () => value)

describe('findHead', () => {
  it.each([
    ['at 1 m', { x: 0.9, y: 1.3, head: 0.12 }],
    ['at 2 m', ALONE],
    ['at 3 m, where a head is three cells wide', { x: 0.9, y: 0.9, head: 0.035 }],
    ['off to one side', { x: 0.35, y: 0.95, head: 0.05 }],
  ])('finds the middle and the width of the head %s', (_, person) => {
    const head = findHead(drawPerson(person, ASPECT).cells, ASPECT)
    expect(off(head, person)).toBeLessThan(CLOSE)
    expect(Math.abs((head?.width ?? 0) / (person.head * 2) - 1)).toBeLessThan(0.1)
    expect(Math.abs(head?.tilt ?? 1)).toBeLessThan(DEGREE)
  })

  it('measures on the screen, not in the stretched mask: the same person in a square frame', () => {
    const head = findHead(drawPerson({ x: 0.5, y: 0.9, head: 0.06 }, 1).cells, 1)
    expect(off(head, { x: 0.5, y: 0.9, head: 0.06 }, 1)).toBeLessThan(CLOSE)
    expect(head?.width).toBeCloseTo(0.12, 2)
  })

  it.each([
    ['one arm', ['left']],
    ['the other arm', ['right']],
    ['both arms', ['left', 'right']],
  ] as const)('takes the head, not a hand, with %s raised past it, with no earlier head to go by', (_, raised) => {
    const person = { ...ALONE, raised }
    expect(off(findHead(drawPerson(person, ASPECT).cells, ASPECT), person)).toBeLessThan(CLOSE)
  })

  it('finds nothing in an empty mask', () => {
    expect(findHead({ data: new Uint8Array(78 * 78), width: 78, height: 78 }, ASPECT)).toBeNull()
  })

  it.each([20, -20, 12, -8])('gives the lean of the body, %i degrees, the same way and by the same angle', (degrees) => {
    const person = { ...ALONE, lean: degrees * DEGREE }
    const head = findHead(drawPerson(person, ASPECT).cells, ASPECT)
    expect(off(head, person)).toBeLessThan(CLOSE)
    expect(Math.abs((head?.tilt ?? 99) / DEGREE - degrees)).toBeLessThan(1.5)
  })

  it('reads a strong lean a little short, where the raised shoulder runs into the head', () => {
    const person = { ...ALONE, lean: -30 * DEGREE }
    const head = findHead(drawPerson(person, ASPECT).cells, ASPECT)
    expect(off(head, person)).toBeLessThan(2 * CLOSE)
    expect((head?.tilt ?? 0) / DEGREE).toBeLessThan(-26)
    expect((head?.tilt ?? 0) / DEGREE).toBeGreaterThan(-30.5)
  })

  it('keeps the lean steady when an arm goes up, on either side', () => {
    const tiltOf = (person: DrawnPerson): number => (findHead(drawPerson(person, ASPECT).cells, ASPECT)?.tilt ?? 99) / DEGREE
    const leaning = { ...ALONE, lean: 20 * DEGREE }
    const down = tiltOf(leaning)
    expect(Math.abs(tiltOf({ ...leaning, raised: ['left'] }) - down)).toBeLessThan(1)
    expect(Math.abs(tiltOf({ ...leaning, raised: ['right'] }) - down)).toBeLessThan(1)
    expect(Math.abs(tiltOf({ ...ALONE, raised: ['right'] }))).toBeLessThan(1)
  })

  it('leaves the lean open when only the head shows', () => {
    // The hips are far below the frame, so no chest is in it.
    const head = findHead(drawPerson({ x: 0.9, y: 2.2, head: 0.22 }, ASPECT).cells, ASPECT)
    expect(head).not.toBeNull()
    expect(head?.tilt).toBeNull()
  })
})

describe('HeadTracker', () => {
  it('follows the head as the person moves', () => {
    const tracker = new HeadTracker()
    const walk = Array.from({ length: 20 }, (_, index) => ({ ...ALONE, x: 0.5 + index * 0.03 }))
    const heads = track(tracker, walk.map((person) => [person]))
    heads.forEach((head, index) => expect(off(head, walk[index] ?? ALONE)).toBeLessThan(CLOSE))
  })

  it('stays on the head through raised arms', () => {
    const tracker = new HeadTracker()
    const heads = track(tracker, [
      ...times(3, [ALONE]),
      ...times(10, [{ ...ALONE, raised: ['left'] as const }]),
      ...times(10, [{ ...ALONE, raised: ['left', 'right'] as const }]),
      ...times(3, [ALONE]),
    ])
    heads.forEach((head) => expect(off(head, ALONE)).toBeLessThan(CLOSE))
  })

  it('stays on the head when the hands meet over it, and takes its place up again as they part', () => {
    const tracker = new HeadTracker()
    const joined: DrawnPerson = { ...ALONE, raised: ['left', 'right'], joined: true }
    // The top of that outline is the hands, well above the head.
    expect(off(findHead(drawPerson(joined, ASPECT).cells, ASPECT), ALONE)).toBeGreaterThan(0.1)
    const held = Math.floor(JUMP_MS / MASK_MS) + 4
    const heads = track(tracker, [...times(3, [ALONE]), ...times(held, [joined]), ...times(3, [ALONE])])
    heads.forEach((head) => expect(off(head, ALONE)).toBeLessThan(2 * CLOSE))
    expect(off(heads.at(-1) ?? null, ALONE)).toBeLessThan(CLOSE)
  })

  it('gives in to a jump that lasts, and looks for the head afresh', () => {
    const tracker = new HeadTracker()
    const moved = { ...ALONE, x: 1.4 }
    const heads = track(tracker, [...times(3, [ALONE]), ...times(Math.ceil(JUMP_MS / MASK_MS) + 2, [moved])])
    expect(off(heads[4] ?? null, ALONE)).toBeLessThan(CLOSE)
    expect(off(heads.at(-1) ?? null, moved)).toBeLessThan(CLOSE)
  })

  it('takes a head that moved while the person was missed, counting all the time since it was last taken', () => {
    const tracker = new HeadTracker()
    // 1.2 head widths on: too far for one mask's time, not for the quarter second that went by.
    const moved = { ...ALONE, x: ALONE.x + 1.2 * 2 * ALONE.head }
    const heads = track(tracker, [...times(3, [ALONE]), ...times(5, []), [moved]])
    expect(off(heads.at(-1) ?? null, moved)).toBeLessThan(CLOSE)
  })

  it('still refuses that move from one mask to the next', () => {
    const tracker = new HeadTracker()
    const moved = { ...ALONE, x: ALONE.x + 1.2 * 2 * ALONE.head }
    const heads = track(tracker, [...times(3, [ALONE]), [moved]])
    expect(off(heads.at(-1) ?? null, ALONE)).toBeLessThan(CLOSE)
  })

  it('keeps the last lean for a moment while only the head shows, then eases it upright', () => {
    const tracker = new HeadTracker()
    const leaning = { ...ALONE, lean: 15 * DEGREE }
    const whole = drawPerson(leaning, ASPECT)
    // The same mask cut off under the neck: nothing of the chest to read the lean from.
    const { head: headSize } = leaning
    const cut = Math.ceil((headOfDrawn(leaning, ASPECT).y + 2 * headSize) * whole.cells.height)
    const data = whole.cells.data.map((value, index) => (Math.floor(index / whole.cells.width) < cut ? value : 0))
    const bust = { ...whole, cells: { ...whole.cells, data } }
    expect(findHead(bust.cells, ASPECT)?.tilt).toBeNull()
    let at = 0
    const tiltAfter = (shape: typeof whole, ms: number): number => {
      for (let elapsed = 0; elapsed < ms; elapsed += MASK_MS) {
        at += MASK_MS
        tracker.step([shape], ASPECT, at)
      }
      return (tracker.ease(1000).head?.tilt ?? 99) / DEGREE
    }
    const read = tiltAfter(whole, 200)
    expect(read).toBeGreaterThan(13)
    expect(tiltAfter(bust, TILT_HOLD_MS)).toBeCloseTo(read, 3)
    const easing = tiltAfter(bust, 300)
    expect(easing).toBeGreaterThan(0.3 * read)
    expect(easing).toBeLessThan(0.7 * read)
    expect(tiltAfter(bust, 3000)).toBeLessThan(0.1)
    expect(tiltAfter(whole, 200)).toBeCloseTo(read, 1)
  })

  describe('with a second person', () => {
    const FIRST: DrawnPerson = { x: 1.2, y: 0.9, head: 0.06 }
    const second = (x: number, head: number): DrawnPerson => ({ x, y: 0.9, head })
    const ratio = (a: DrawnPerson, b: DrawnPerson): number => areaOf(drawPerson(a, ASPECT).cells) / areaOf(drawPerson(b, ASPECT).cells)

    it('keeps to the first while a smaller one walks in, apart from them', () => {
      const tracker = new HeadTracker()
      const walk = Array.from({ length: 30 }, (_, index) => second(0.1 + index * 0.02, 0.045))
      const heads = track(tracker, [...times(2, [FIRST]), ...walk.map((walker) => [walker, FIRST])])
      heads.forEach((head) => expect(off(head, FIRST)).toBeLessThan(CLOSE))
    })

    it('keeps to the first while the other walks across in front of them, overlapping', () => {
      const tracker = new HeadTracker()
      const walk = Array.from({ length: 40 }, (_, index) => second(0.8 + index * 0.02, 0.055))
      const heads = track(tracker, [...times(2, [FIRST]), ...walk.map((walker) => [walker, FIRST])])
      heads.forEach((head) => expect(off(head, FIRST)).toBeLessThan(CLOSE))
    })

    it('keeps to the first when the other is larger, but not clearly', () => {
      const tracker = new HeadTracker()
      const other = second(0.5, 0.065)
      expect(ratio(other, FIRST)).toBeGreaterThan(1)
      expect(ratio(other, FIRST)).toBeLessThan(LARGER_RATIO)
      const heads = track(tracker, [...times(2, [FIRST]), ...times(60, [other, FIRST])])
      heads.forEach((head) => expect(off(head, FIRST)).toBeLessThan(CLOSE))
    })

    it('goes over to one who is clearly larger, once they have been for a second', () => {
      const tracker = new HeadTracker()
      const other = second(0.5, 0.075)
      expect(ratio(other, FIRST)).toBeGreaterThan(LARGER_RATIO)
      const before = Math.floor(LARGER_MS / MASK_MS)
      const heads = track(tracker, [...times(2, [FIRST]), ...times(before + 4, [other, FIRST])])
      heads.slice(0, before + 1).forEach((head) => expect(off(head, FIRST)).toBeLessThan(CLOSE))
      expect(off(heads.at(-1) ?? null, other)).toBeLessThan(CLOSE)
    })

    it('does not count someone who was clearly larger only for a moment', () => {
      const tracker = new HeadTracker()
      const other = second(0.5, 0.075)
      const small = second(0.5, 0.05)
      const blip = [...times(15, [other, FIRST]), ...times(2, [small, FIRST])]
      const heads = track(tracker, [...times(2, [FIRST]), ...blip, ...blip, ...blip])
      heads.forEach((head) => expect(off(head, FIRST)).toBeLessThan(CLOSE))
    })

    it('goes over to the other when the first leaves', () => {
      const tracker = new HeadTracker()
      const other = second(0.5, 0.045)
      const heads = track(tracker, [...times(4, [other, FIRST]), ...times(Math.ceil(LOST_MS / MASK_MS) + 2, [other])])
      expect(off(heads[3] ?? null, FIRST)).toBeLessThan(CLOSE)
      expect(off(heads.at(-1) ?? null, other)).toBeLessThan(CLOSE)
    })
  })

  it('holds the head through a mask or two that miss the person, then lets it go when they have left', () => {
    const tracker = new HeadTracker()
    const missed = Math.floor(LOST_MS / MASK_MS) - 1
    const heads = track(tracker, [...times(3, [ALONE]), ...times(missed, []), ...times(2, [ALONE]), ...times(Math.ceil(LOST_MS / MASK_MS) + 1, [])])
    heads.slice(0, 3 + missed + 2).forEach((head) => expect(off(head, ALONE)).toBeLessThan(CLOSE))
    expect(heads.at(-1)).toBeNull()
  })

  it('fades out when the person leaves and in when one comes, instead of jumping', () => {
    const tracker = new HeadTracker()
    tracker.step([drawPerson(ALONE, ASPECT)], ASPECT, 0)
    const rising = [16, 16, 16].map((ms) => tracker.ease(ms).presence)
    expect(rising[0]).toBeGreaterThan(0)
    expect(rising[2]).toBeLessThan(0.5)
    expect(rising[2]).toBeGreaterThan(rising[0] ?? 1)
    expect(tracker.ease(2000).presence).toBeGreaterThan(0.99)
    tracker.step([], ASPECT, 1000)
    tracker.step([], ASPECT, 1000 + LOST_MS)
    const falling = tracker.ease(16)
    expect(falling.presence).toBeLessThan(1)
    expect(falling.presence).toBeGreaterThan(0.9)
    // What is drawn stays where the head was while it fades.
    expect(off(falling.head, ALONE)).toBeLessThan(CLOSE)
    expect(tracker.ease(3000).presence).toBeLessThan(0.01)
  })

  it('smooths only lightly: most of the way to a new head within a tenth of a second', () => {
    const tracker = new HeadTracker()
    const next = { ...ALONE, x: ALONE.x + 0.03 }
    tracker.step([drawPerson(ALONE, ASPECT)], ASPECT, 0)
    tracker.ease(1000)
    tracker.step([drawPerson(next, ASPECT)], ASPECT, MASK_MS)
    const first = tracker.ease(16).head
    expect(off(first, ALONE)).toBeGreaterThan(0.002)
    expect(off(first, next)).toBeGreaterThan(0.002)
    for (let frame = 0; frame < 5; frame++) tracker.ease(16)
    const last = tracker.ease(16).head
    const settled = tracker.ease(1000).head
    expect(Math.abs((last?.x ?? 9) - (settled?.x ?? 0)) * ASPECT).toBeLessThan(0.006)
  })

  it('starts over after a reset: nobody is followed, and the largest of the new picture is', () => {
    const tracker = new HeadTracker()
    const small: DrawnPerson = { x: 0.4, y: 0.9, head: 0.04 }
    track(tracker, times(5, [small]))
    tracker.reset()
    expect(tracker.ease(3000).presence).toBeLessThan(0.01)
    // Without the reset the small one would be kept for a second, and a head this far off would be refused as a jump.
    const heads = track(tracker, times(2, [small, ALONE]), 5000)
    heads.forEach((head) => expect(off(head, ALONE)).toBeLessThan(CLOSE))
  })
})
