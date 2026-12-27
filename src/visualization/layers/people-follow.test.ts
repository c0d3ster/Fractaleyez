import { describe, expect, it } from 'vitest'

import { DrawnPerson, drawPerson, headOfDrawn } from '../person-mask/drawn-person'
import { LOST_MS } from '../person-mask'
import { Follow, FollowFrame, FollowSettings, PeopleFollow } from './people-follow'
import { Crop, cropToFill, FULL_CROP, toScreen } from './video-crop'

const ASPECT = 16 / 9
const FRAME_MS = 16
const MASK_MS = 48
const CROSSFADE_MS = 400
const SCREEN = { aspect: ASPECT, crossfadeMs: CROSSFADE_MS }
const DEGREE = Math.PI / 180
/** How close a head has to be found, as a share of the screen. */
const CLOSE = 0.015
const BOTH: FollowSettings = { thirdEye: false, tunnel: true, lean: true }
const OFF: FollowSettings = { thirdEye: false, tunnel: false, lean: false }
const EYE: FollowSettings = { thirdEye: true, tunnel: false, lean: false }

// Left of the middle of the frame and leaning to the frame's right.
const DANCER: DrawnPerson = { x: 0.5, y: 0.9, head: 0.06, lean: 15 * DEGREE }
const CLIP = { name: 'a clip' }

type Run = { follow: PeopleFollow; clock: { ms: number }; last: Follow }

const start = (): Run => ({ follow: new PeopleFollow(), clock: { ms: 0 }, last: { tunnel: { x: 0, y: 0 }, lean: 0, eye: 0, head: null } })

/** Draws frames for `ms`, with a new mask of `people` every third one, and returns what the last frame gave. `people` null is no mask at all. */
const play = (run: Run, ms: number, settings: FollowSettings, people: readonly DrawnPerson[] | null, source: object | null = null): Follow => {
  const shapes = people?.map((person) => drawPerson(person, ASPECT)) ?? null
  for (let elapsed = 0; elapsed < ms; elapsed += FRAME_MS) {
    run.clock.ms += FRAME_MS
    const frame: FollowFrame | null = shapes && { people: shapes, isMirrored: source === null, source, arrivedAt: Math.floor(run.clock.ms / MASK_MS) * MASK_MS, crop: FULL_CROP }
    run.last = run.follow.step(FRAME_MS, settings, frame, SCREEN)
  }
  return run.last
}

describe('PeopleFollow', () => {
  it('gives nothing, and follows nobody, with both effects off', () => {
    const run = start()
    expect(play(run, 500, OFF, [DANCER])).toEqual({ tunnel: { x: 0, y: 0 }, lean: 0, eye: 0, head: null })
  })

  it('puts the head where the person is on a clip, which is drawn as it is', () => {
    const { head } = play(start(), 2000, BOTH, [DANCER], CLIP)
    const want = headOfDrawn(DANCER, ASPECT)
    expect(Math.abs((head?.x ?? 9) - (want.x))).toBeLessThan(CLOSE)
    expect(Math.abs((head?.y ?? 9) - (want.y))).toBeLessThan(CLOSE)
    expect(Math.abs((head?.width ?? 0) - 0.12)).toBeLessThan(CLOSE)
    expect(head?.presence).toBeGreaterThan(0.99)
  })

  it('puts it on the other side on the camera, which is drawn mirrored', () => {
    const { head } = play(start(), 2000, BOTH, [DANCER], null)
    const want = headOfDrawn(DANCER, ASPECT)
    expect(Math.abs((head?.x ?? 9) - (1 - want.x))).toBeLessThan(CLOSE)
    expect(Math.abs((head?.y ?? 9) - (want.y))).toBeLessThan(CLOSE)
  })

  describe('Tunnel', () => {
    it('sends the far end to the head: from the middle of the screen, y up', () => {
      const { tunnel } = play(start(), 2000, BOTH, [DANCER], CLIP)
      const want = headOfDrawn(DANCER, ASPECT)
      expect(tunnel.x).toBeCloseTo(2 * want.x - 1, 2)
      expect(Math.abs(tunnel.y - (1 - 2 * want.y))).toBeLessThan(2 * CLOSE)
      // The dancer is left of the middle and above it.
      expect(tunnel.x).toBeLessThan(-0.2)
      expect(tunnel.y).toBeGreaterThan(0)
    })

    it('goes to the mirrored side on the camera', () => {
      const clip = play(start(), 2000, BOTH, [DANCER], CLIP).tunnel
      const camera = play(start(), 2000, BOTH, [DANCER], null).tunnel
      expect(camera.x).toBeCloseTo(-clip.x, 3)
      expect(camera.y).toBeCloseTo(clip.y, 3)
    })

    it('eases back with nobody in frame, and out again when someone comes', () => {
      const run = start()
      const there = play(run, 2000, BOTH, [DANCER], CLIP).tunnel.x
      play(run, LOST_MS + MASK_MS, BOTH, [], CLIP)
      const leaving = play(run, 100, BOTH, [], CLIP).tunnel.x
      expect(Math.abs(leaving)).toBeLessThan(Math.abs(there))
      expect(Math.abs(leaving)).toBeGreaterThan(0.1 * Math.abs(there))
      expect(play(run, 4000, BOTH, [], CLIP).tunnel).toEqual({ x: 0, y: 0 })
      expect(play(run, 2000, BOTH, [DANCER], CLIP).tunnel.x).toBeCloseTo(there, 2)
    })

    it('comes in and goes out over the crossfade time when it is switched', () => {
      const run = start()
      const onlyLean: FollowSettings = { thirdEye: false, tunnel: false, lean: true }
      play(run, 2000, onlyLean, [DANCER], CLIP)
      expect(run.last.tunnel).toEqual({ x: 0, y: 0 })
      const full = 2 * headOfDrawn(DANCER, ASPECT).x - 1
      const half = play(run, CROSSFADE_MS / 2, BOTH, [DANCER], CLIP).tunnel.x
      expect(half / full).toBeGreaterThan(0.4)
      expect(half / full).toBeLessThan(0.6)
      expect(play(run, CROSSFADE_MS, BOTH, [DANCER], CLIP).tunnel.x).toBeCloseTo(full, 2)
      const out = play(run, CROSSFADE_MS / 2, onlyLean, [DANCER], CLIP).tunnel.x
      expect(out / full).toBeGreaterThan(0.4)
      expect(out / full).toBeLessThan(0.6)
      expect(play(run, CROSSFADE_MS, onlyLean, [DANCER], CLIP).tunnel).toEqual({ x: 0, y: 0 })
    })
  })

  describe('Lean', () => {
    it.each([15, -20])('tilts the same way as the person on a clip, by about the same angle (%i degrees)', (degrees) => {
      const { lean } = play(start(), 2000, BOTH, [{ ...DANCER, lean: degrees * DEGREE }], CLIP)
      expect(Math.abs(lean / DEGREE - degrees)).toBeLessThan(3)
    })

    it('tilts the way the person is seen to lean on the mirrored camera', () => {
      // Leaning to the frame's right is to the left on the screen: counter-clockwise.
      const { lean } = play(start(), 2000, BOTH, [DANCER], null)
      expect(Math.abs(lean / DEGREE + 15)).toBeLessThan(3)
    })

    it('stays steady when the person raises both arms', () => {
      const run = start()
      const down = play(run, 2000, BOTH, [DANCER], CLIP).lean
      const up = play(run, 1000, BOTH, [{ ...DANCER, raised: ['left', 'right'] }], CLIP).lean
      expect(Math.abs(up - down) / DEGREE).toBeLessThan(2)
    })

    it('eases back to 0 with nobody in frame', () => {
      const run = start()
      const there = play(run, 2000, BOTH, [DANCER], CLIP).lean
      play(run, LOST_MS + MASK_MS, BOTH, [], CLIP)
      const leaving = play(run, 100, BOTH, [], CLIP).lean
      expect(leaving).toBeLessThan(there)
      expect(leaving).toBeGreaterThan(0)
      expect(play(run, 4000, BOTH, [], CLIP).lean).toBe(0)
    })

    it('eases back to 0 when it is turned off, with the person still there, and is then exactly 0', () => {
      const run = start()
      const onlyTunnel: FollowSettings = { thirdEye: false, tunnel: true, lean: false }
      const there = play(run, 2000, BOTH, [DANCER], CLIP).lean
      const going = play(run, CROSSFADE_MS / 2, onlyTunnel, [DANCER], CLIP).lean
      expect(going / there).toBeGreaterThan(0.4)
      expect(going / there).toBeLessThan(0.6)
      expect(play(run, CROSSFADE_MS, onlyTunnel, [DANCER], CLIP).lean).toBe(0)
    })

    it('eases back when both are turned off, where no mask comes any more', () => {
      const run = start()
      const there = play(run, 2000, BOTH, [DANCER], CLIP).lean
      const going = play(run, 100, OFF, null).lean
      expect(going).toBeGreaterThan(0)
      expect(going).toBeLessThan(there)
      expect(play(run, CROSSFADE_MS, OFF, null)).toEqual({ tunnel: { x: 0, y: 0 }, lean: 0, eye: 0, head: null })
    })
  })

  describe('Third eye', () => {
    it('runs the tracker alone, and gives the head with nothing for Tunnel and Lean', () => {
      const { eye, head, tunnel, lean } = play(start(), 2000, EYE, [DANCER], CLIP)
      const want = headOfDrawn(DANCER, ASPECT)
      expect(eye).toBeGreaterThan(0.99)
      expect(Math.abs((head?.x ?? 9) - (want.x))).toBeLessThan(CLOSE)
      expect(Math.abs((head?.y ?? 9) - (want.y))).toBeLessThan(CLOSE)
      expect(tunnel).toEqual({ x: 0, y: 0 })
      expect(lean).toBe(0)
    })

    it('is exactly 0 while it is off, with Tunnel and Lean following', () => {
      expect(play(start(), 2000, BOTH, [DANCER], CLIP).eye).toBe(0)
    })

    it('gives the head on the mirrored side on the camera, tilted the way it is seen', () => {
      const clip = play(start(), 2000, EYE, [DANCER], CLIP).head
      const camera = play(start(), 2000, EYE, [DANCER], null).head
      expect(camera?.x).toBeCloseTo(1 - (clip?.x ?? 0), 3)
      expect(camera?.tilt).toBeCloseTo(-(clip?.tilt ?? 0), 3)
    })

    it('comes in over the crossfade time, and eases back when it is turned off, with the person still there', () => {
      const run = start()
      play(run, 2000, BOTH, [DANCER], CLIP)
      const all: FollowSettings = { ...BOTH, thirdEye: true }
      const half = play(run, CROSSFADE_MS / 2, all, [DANCER], CLIP).eye
      expect(half).toBeGreaterThan(0.4)
      expect(half).toBeLessThan(0.6)
      expect(play(run, CROSSFADE_MS, all, [DANCER], CLIP).eye).toBeGreaterThan(0.99)
      const out = play(run, CROSSFADE_MS / 2, BOTH, [DANCER], CLIP).eye
      expect(out).toBeGreaterThan(0.4)
      expect(out).toBeLessThan(0.6)
      expect(play(run, CROSSFADE_MS, BOTH, [DANCER], CLIP).eye).toBe(0)
    })

    it('eases back when it is turned off alone, where no mask comes any more, from the head it was on', () => {
      const run = start()
      const there = play(run, 2000, EYE, [DANCER], CLIP)
      const going = play(run, 100, OFF, null)
      expect(going.eye).toBeGreaterThan(0)
      expect(going.eye).toBeLessThan(there.eye)
      expect(going.head?.x).toBeCloseTo(there.head?.x ?? 0, 3)
      expect(play(run, CROSSFADE_MS, OFF, null)).toEqual({ tunnel: { x: 0, y: 0 }, lean: 0, eye: 0, head: null })
    })

    it('eases back with nobody in frame, and out again when someone comes', () => {
      const run = start()
      play(run, 2000, EYE, [DANCER], CLIP)
      play(run, LOST_MS + MASK_MS, EYE, [], CLIP)
      const leaving = play(run, 100, EYE, [], CLIP).eye
      expect(leaving).toBeGreaterThan(0.1)
      expect(leaving).toBeLessThan(1)
      expect(play(run, 4000, EYE, [], CLIP).eye).toBe(0)
      expect(play(run, 2000, EYE, [DANCER], CLIP).eye).toBeGreaterThan(0.99)
    })
  })

  describe('a change of source', () => {
    const SMALL: DrawnPerson = { x: 1.3, y: 0.9, head: 0.045 }

    it('starts over: the largest person of the new picture is followed at once, not the one kept from the old', () => {
      const run = start()
      play(run, 1000, BOTH, [SMALL], CLIP)
      // In the same picture the small one is kept: the other is not clearly larger for a second yet.
      const kept = play(run, 300, BOTH, [SMALL, DANCER], CLIP).head
      expect(kept?.x).toBeCloseTo(headOfDrawn(SMALL, ASPECT).x, 2)
      // Another clip with the same two people: nobody is carried over.
      const next = play(run, 300, BOTH, [SMALL, DANCER], { name: 'another clip' }).head
      expect(next?.x).toBeCloseTo(headOfDrawn(DANCER, ASPECT).x, 2)
    })

    it('starts over from a clip to the camera, on the mirrored side', () => {
      const run = start()
      play(run, 1000, BOTH, [SMALL], CLIP)
      const head = play(run, 300, BOTH, [SMALL, DANCER], null).head
      expect(Math.abs((head?.x ?? 9) - (1 - headOfDrawn(DANCER, ASPECT).x))).toBeLessThan(CLOSE)
    })

    it.each([
      ['a clip to the camera', CLIP, null],
      ['the camera to a clip', null, CLIP],
    ])('does not jump the head on show to the other side from %s', (_, from, to) => {
      const run = start()
      const before = play(run, 2000, BOTH, [DANCER], from)
      // The first frame of the new picture: the same person, who is now drawn the other way round.
      const after = play(run, FRAME_MS, BOTH, [DANCER], to)
      const moved = Math.abs((after.head?.x ?? 9) - (before.head?.x ?? 0))
      const across = Math.abs(1 - 2 * (before.head?.x ?? 0))
      expect(across).toBeGreaterThan(0.2)
      expect(moved).toBeLessThan(0.5 * across)
      expect(Math.abs(after.tunnel.x - before.tunnel.x)).toBeLessThan(across)
      expect(Math.abs(after.lean - before.lean) / DEGREE).toBeLessThan(8)
      // And then it goes to where the new picture has them.
      const settled = play(run, 2000, BOTH, [DANCER], to)
      expect(settled.head?.x).toBeCloseTo(1 - (before.head?.x ?? 0), 2)
      expect(settled.lean).toBeCloseTo(-before.lean, 2)
    })

    it('leaves the head on show where it is when the new picture has nobody', () => {
      const run = start()
      const before = play(run, 2000, BOTH, [DANCER], CLIP)
      const after = play(run, FRAME_MS, BOTH, [], null)
      expect(after.head?.x).toBeCloseTo(before.head?.x ?? 0, 9)
      expect(after.head?.tilt).toBeCloseTo(before.head?.tilt ?? 0, 9)
    })

    it('starts over after the mask was away (Video off and on again)', () => {
      const run = start()
      play(run, 1000, BOTH, [SMALL], CLIP)
      play(run, 100, BOTH, null)
      const head = play(run, 300, BOTH, [SMALL, DANCER], CLIP).head
      expect(Math.abs((head?.x ?? 9) - (headOfDrawn(DANCER, ASPECT).x))).toBeLessThan(CLOSE)
    })
  })

  it.each([[CLIP, false], [null, true]])('gives the head where it is on a cropped picture (from %o, mirrored: %s)', (source, isMirrored) => {
    const people = [drawPerson(DANCER, ASPECT)]
    const headOn = (aspect: number, part: Crop): Follow['head'] => {
      const follow = new PeopleFollow()
      let last = start().last
      for (let ms = 0; ms < 2000; ms += FRAME_MS) last = follow.step(FRAME_MS, EYE, { people, isMirrored, source, arrivedAt: Math.floor(ms / MASK_MS) * MASK_MS, crop: part }, { aspect, crossfadeMs: CROSSFADE_MS })
      return last.head
    }
    const portrait = 390 / 844
    const crop = cropToFill(ASPECT, portrait, 0.3)
    const whole = headOn(ASPECT, FULL_CROP)
    const cropped = headOn(portrait, crop)
    const { x, y } = toScreen(headOfDrawn(DANCER, ASPECT), crop, isMirrored)
    expect([cropped?.x, cropped?.y]).toEqual([expect.closeTo(x, 1), expect.closeTo(y, 1)])
    // As large and as tilted as on a screen with the picture's own shape: nothing is stretched.
    expect([cropped?.width, cropped?.tilt]).toEqual([expect.closeTo(whole?.width ?? NaN), expect.closeTo(whole?.tilt ?? NaN)])
  })

  it('steps the tracker once per new mask, not once per frame: the same mask again changes nothing', () => {
    const follow = new PeopleFollow()
    const first = [drawPerson(DANCER, ASPECT)]
    const moved = [drawPerson({ ...DANCER, x: 1.2 }, ASPECT)]
    for (let frame = 0; frame < 60; frame++) follow.step(FRAME_MS, BOTH, { people: first, isMirrored: false, source: CLIP, arrivedAt: 100, crop: FULL_CROP }, SCREEN)
    // Other people under the same arrival time are the same mask, so they are not looked at.
    let last = follow.step(FRAME_MS, BOTH, { people: moved, isMirrored: false, source: CLIP, arrivedAt: 100, crop: FULL_CROP }, SCREEN)
    for (let frame = 0; frame < 60; frame++) last = follow.step(FRAME_MS, BOTH, { people: moved, isMirrored: false, source: CLIP, arrivedAt: 100, crop: FULL_CROP }, SCREEN)
    expect(last.head?.x).toBeCloseTo(headOfDrawn(DANCER, ASPECT).x, 2)
  })
})
