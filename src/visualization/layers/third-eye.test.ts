import { describe, expect, it } from 'vitest'

import { TAU } from '../../config/heading'
import { FULL_BOUNDS } from '../../utils/opaqueBounds'
import { DrawnPerson, drawPerson, headOfDrawn } from '../person-mask/drawn-person'
import { FollowSettings, PeopleFollow } from './people-follow'
import { EyeDrop } from './eye-drop'
import { blendPlace, EYE_RAISE, EYE_SPAN, eyePlace, EyeTurn, LogoPlace, ThirdEye } from './third-eye'

const ASPECT = 16 / 9
const DEGREE = Math.PI / 180
const HEAD = { x: 0.4, y: 0.3, width: 0.12, tilt: 0 }
const STORED: LogoPlace = { x: 0.5, y: 0.5, height: 0.25, tilt: 0 }

describe('eyePlace', () => {
  it('puts the logo on the forehead: over the middle of an upright head, above it', () => {
    const place = eyePlace({ head: HEAD, aspect: ASPECT }, 1, FULL_BOUNDS)
    expect(place.x).toBeCloseTo(HEAD.x, 6)
    expect(place.y).toBeCloseTo(HEAD.y - EYE_RAISE * HEAD.width, 6)
    // Inside the head: under its top, which is about 0.65 widths above its middle.
    expect(place.y).toBeGreaterThan(HEAD.y - 0.65 * HEAD.width)
  })

  it('sizes it to the head: twice the head is twice the logo', () => {
    const near = eyePlace({ head: { ...HEAD, width: 0.24 }, aspect: ASPECT }, 1, FULL_BOUNDS)
    const far = eyePlace({ head: HEAD, aspect: ASPECT }, 1, FULL_BOUNDS)
    expect(far.height).toBeCloseTo(EYE_SPAN * HEAD.width, 6)
    expect(near.height).toBeCloseTo(2 * far.height, 6)
  })

  it('fits the longer side of a wide image, and of what shows of one with see-through margins', () => {
    const wide = eyePlace({ head: HEAD, aspect: ASPECT }, 2, FULL_BOUNDS)
    expect(wide.height * 2).toBeCloseTo(EYE_SPAN * HEAD.width, 6)
    const margins = eyePlace({ head: HEAD, aspect: ASPECT }, 1, { left: 0.25, right: 0.75, top: 0.25, bottom: 0.75 })
    expect(margins.height * 0.5).toBeCloseTo(EYE_SPAN * HEAD.width, 6)
  })

  it('centers what shows of the image on the forehead, not its frame', () => {
    const bounds = { left: 0.5, right: 1, top: 0, bottom: 0.5 }
    const place = eyePlace({ head: HEAD, aspect: ASPECT }, 1, bounds)
    // What shows is the top right quarter: its middle is a quarter of the frame right of and above the frame's.
    expect(place.x + 0.25 * place.height / ASPECT).toBeCloseTo(HEAD.x, 6)
    expect(place.y - 0.25 * place.height).toBeCloseTo(HEAD.y - EYE_RAISE * HEAD.width, 6)
  })

  it('tilts with the head, and goes up along it: a head leaning clockwise has its forehead to the right', () => {
    const tilt = 20 * DEGREE
    const place = eyePlace({ head: { ...HEAD, tilt }, aspect: ASPECT }, 1, FULL_BOUNDS)
    expect(place.tilt).toBe(tilt)
    expect((place.x - HEAD.x) * ASPECT).toBeCloseTo(EYE_RAISE * HEAD.width * Math.sin(tilt), 6)
    expect(place.y - HEAD.y).toBeCloseTo(-EYE_RAISE * HEAD.width * Math.cos(tilt), 6)
    const other = eyePlace({ head: { ...HEAD, tilt: -tilt }, aspect: ASPECT }, 1, FULL_BOUNDS)
    expect(other.x).toBeLessThan(HEAD.x)
  })

  it('gives no size for an image with nothing to show', () => {
    expect(eyePlace({ head: HEAD, aspect: ASPECT }, 1, { left: 0.5, right: 0.5, top: 0.5, bottom: 0.5 }).height).toBe(0)
  })
})

describe('blendPlace', () => {
  const eye = eyePlace({ head: { ...HEAD, tilt: 10 * DEGREE }, aspect: ASPECT }, 1, FULL_BOUNDS)

  it('is the stored place at 0 and the forehead at 1', () => {
    expect(blendPlace(STORED, eye, 0)).toEqual(STORED)
    const there = blendPlace(STORED, eye, 1)
    expect(there.x).toBeCloseTo(eye.x, 9)
    expect(there.y).toBeCloseTo(eye.y, 9)
    expect(there.height).toBeCloseTo(eye.height, 9)
    expect(there.tilt).toBeCloseTo(eye.tilt, 9)
  })

  it('eases position, size and tilt together in between', () => {
    const half = blendPlace(STORED, eye, 0.5)
    expect(half.x).toBeCloseTo((STORED.x + eye.x) / 2, 9)
    expect(half.y).toBeCloseTo((STORED.y + eye.y) / 2, 9)
    expect(half.height).toBeCloseTo((STORED.height + eye.height) / 2, 9)
    expect(half.tilt).toBeCloseTo(eye.tilt / 2, 9)
  })

  it('never changes the stored place it is given', () => {
    const stored = { ...STORED }
    blendPlace(stored, eye, 0.7)
    expect(stored).toEqual(STORED)
  })
})

describe('EyeTurn', () => {
  /** The turns drawn for each frame's angle (degrees) and share, in degrees. */
  const show = (turn: EyeTurn, frames: ReadonlyArray<readonly [number, number | null]>): number[] =>
    frames.map(([angle, own]) => turn.show(angle * DEGREE, own) / DEGREE)

  const expectTurns = (turns: number[], want: number[]): void => {
    turns.forEach((turn, i) => expect(turn).toBeCloseTo(want[i]!, 6))
  }

  it('is the angle as it is with the eye away', () => {
    expect(new EyeTurn().show(350 * DEGREE, null)).toBe(350 * DEGREE)
  })

  it('takes the short way upright and back from a turn just short of a full one', () => {
    expectTurns(show(new EyeTurn(), [[350, 1], [350, 0.5], [350, 0], [350, 0.5], [350, 1]]), [-10, -5, 0, -5, -10])
  })

  it('does not jump when the angle wraps with the eye part of the way in', () => {
    expectTurns(show(new EyeTurn(), [[2, 0.5], [358, 0.5], [2, 0.5]]), [1, -1, 1])
    // Past half a turn it keeps going the way it went.
    expectTurns(show(new EyeTurn(), [[170, 0.5], [190, 0.5]]), [85, 95])
  })

  it('picks the way again once none of the turn shows, so turns made meanwhile are not unwound', () => {
    const turn = new EyeTurn()
    show(turn, [[10, 0.5], [130, 0], [250, 0], [370, 0]])
    expect(turn.show(TAU + 20 * DEGREE, 1) / DEGREE).toBeCloseTo(20, 6)
  })

  it('follows another turn the way that one goes', () => {
    const bearing = new EyeTurn()
    show(bearing, [[170, 0.5], [190, 0.5]])
    const zoom = new EyeTurn()
    zoom.follow(bearing)
    expectTurns(show(zoom, [[190, 0.5]]), [95])
    zoom.follow()
    expectTurns(show(zoom, [[190, 0.5]]), [-85])
  })
})

describe('the Third eye on a drawn person', () => {
  const EYE: FollowSettings = { thirdEye: true, tunnel: false, lean: false }
  const DANCER: DrawnPerson = { x: 0.5, y: 0.9, head: 0.06, lean: 15 * DEGREE }
  const CLIP = { name: 'a clip' }

  /** Follows `person` for two seconds and gives what the logo layer would be handed. */
  const follow = (person: DrawnPerson, source: object | null): ThirdEye => {
    const tracker = new PeopleFollow()
    const people = [drawPerson(person, ASPECT)]
    let last = tracker.step(16, EYE, null, { aspect: ASPECT, crossfadeMs: 400 })
    for (let ms = 16; ms <= 2000; ms += 16) {
      last = tracker.step(16, EYE, { people, isMirrored: source === null, source, arrivedAt: Math.floor(ms / 48) * 48, crop: { x: 0, y: 0, width: 1, height: 1 } }, { aspect: ASPECT, crossfadeMs: 400 })
    }
    if (!last.head) throw new Error('nobody was followed')
    return { head: last.head, amount: last.eye, placeAmount: last.eye, aspect: ASPECT }
  }

  it('lands on the head of a person on a clip: inside its width, above its middle, tilted their way', () => {
    const eye = follow(DANCER, CLIP)
    const place = blendPlace(STORED, eyePlace(eye, 1, FULL_BOUNDS), eye.amount)
    const head = headOfDrawn(DANCER, ASPECT)
    expect(Math.abs(place.x - head.x) * ASPECT).toBeLessThan(0.06)
    expect(place.y).toBeLessThan(head.y)
    expect(place.y).toBeGreaterThan(head.y - 0.12)
    expect(place.height).toBeCloseTo(EYE_SPAN * 0.12, 2)
    expect(Math.abs(place.tilt / DEGREE - 15)).toBeLessThan(2)
  })

  it('lands on the other side on the mirrored camera, tilted the other way', () => {
    const clip = blendPlace(STORED, eyePlace(follow(DANCER, CLIP), 1, FULL_BOUNDS), 1)
    const camera = blendPlace(STORED, eyePlace(follow(DANCER, null), 1, FULL_BOUNDS), 1)
    expect(camera.x).toBeCloseTo(1 - clip.x, 3)
    expect(camera.y).toBeCloseTo(clip.y, 3)
    expect(camera.height).toBeCloseTo(clip.height, 3)
    expect(camera.tilt).toBeCloseTo(-clip.tilt, 3)
  })
})

describe('EyeDrop', () => {
  it('leaves the position with the rest of the eye until a drag drops it, then takes it off at once while the rest eases out', () => {
    const drop = new EyeDrop()
    expect(drop.step(16, true, 0.8, 1000)).toBe(0.8)
    expect(drop.step(16, false, 0.6, 1000)).toBe(0.6)
    drop.drop()
    expect(drop.step(16, false, 0.5, 1000)).toBe(0)
    expect(blendPlace(STORED, { x: 0.9, y: 0.9, height: 0.1, tilt: 1 }, 0.5, 0)).toMatchObject({ x: STORED.x, y: STORED.y, tilt: 0.5 })
  })

  it('eases back to the head when the Third eye is on again before it was out, and is as new once it was', () => {
    const drop = new EyeDrop()
    drop.drop()
    expect(drop.step(250, true, 0.5, 1000)).toBeCloseTo(0.125, 9)
    drop.drop()
    expect(drop.step(16, false, 0, 1000)).toBe(0)
    expect(drop.step(16, true, 0.4, 1000)).toBe(0.4)
  })
})
