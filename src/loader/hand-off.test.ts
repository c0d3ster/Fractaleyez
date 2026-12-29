import { describe, expect, it } from 'vitest'

import { AWAKENING, BLINK, openAt } from '../components/guide/blink'
import { CLOSING_MS, GUIDE_WAIT_MS, type GuidePuppet, HandOff, type HandOffClock, type HandOffStage } from './hand-off'
import { BLINK_AT_MS, type EyePose, eyePose, HAND_OFF_MS, handOffLook, SPIN_MS, STOP_MS, TILT_DEG } from './hand-off-look'

const FRAME_MS = 10
const LOADER_EYE = { x: 700, y: 400, width: 340 }
const GUIDE_EYE = { x: 720, y: 380, width: 140 }

const range = (from: number, to: number, step: number): number[] => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step)

describe('handOffLook', () => {
  it.each(range(0, 355, 5))('stops facing the viewer from %i degrees', (start) => {
    expect(handOffLook(0, start).spinDeg).toBeCloseTo(start)
    const end = handOffLook(STOP_MS, start).spinDeg
    expect(Math.abs(end / 360 - Math.round(end / 360))).toBeLessThan(1e-9)
    // Close enough to the front for the flat eye to take over.
    expect(Math.abs(handOffLook(660, start).spinDeg - end)).toBeLessThan(6)
  })

  it('goes on at the speed it was spinning at, and ends with none', () => {
    const speed = (at: number, start: number): number => handOffLook(at + 1, start).spinDeg - handOffLook(at, start).spinDeg
    range(0, 340, 20).forEach((start) => {
      expect(Math.abs(speed(0, start) - 360 / SPIN_MS)).toBeLessThan(0.01)
      expect(Math.abs(speed(STOP_MS - 1, start))).toBeLessThan(0.01)
    })
  })

  it('fades the title while the eye stops, and moves only after that', () => {
    expect(handOffLook(0, 90)).toMatchObject({ titleOpacity: 1, guideOpacity: 0, blackOpacity: 1, travel: 0, tiltDeg: TILT_DEG })
    expect(handOffLook(STOP_MS, 90)).toMatchObject({ titleOpacity: 0, guideOpacity: 1, blackOpacity: 1, travel: 0, tiltDeg: TILT_DEG })
    expect(handOffLook(HAND_OFF_MS, 90)).toMatchObject({ blackOpacity: 0, travel: 1, tiltDeg: 0 })
    expect(handOffLook(60_000, 90)).toEqual(handOffLook(HAND_OFF_MS, 90))
  })

  it('starts the blink so the eye is shut when the awakening opens it from shut', () => {
    expect(openAt(BLINK, HAND_OFF_MS - BLINK_AT_MS)).toBe(0)
    expect(openAt(AWAKENING, 0)).toBe(0)
  })
})

describe('eyePose', () => {
  it('covers the loader\'s eye at first, and ends in the guide\'s own place', () => {
    const first = eyePose(handOffLook(STOP_MS, 0), LOADER_EYE, GUIDE_EYE)
    expect(GUIDE_EYE.x + first.x).toBe(LOADER_EYE.x)
    expect(GUIDE_EYE.y + first.y).toBe(LOADER_EYE.y)
    expect(GUIDE_EYE.width * first.scale).toBeCloseTo(LOADER_EYE.width)
    const last = eyePose(handOffLook(HAND_OFF_MS, 0), LOADER_EYE, GUIDE_EYE)
    expect([Math.abs(last.x), Math.abs(last.y), last.scale, last.tiltDeg, last.opacity]).toEqual([0, 0, 1, 0, 1])
  })
})

type Setup = {
  handOff: HandOff
  guide: GuidePuppet
  calls: string[]
  poses: (EyePose | null)[]
  advance: (ms: number) => void
  hide: () => void
}

const setup = ({ isStill = false } = {}): Setup => {
  const calls: string[] = []
  const poses: (EyePose | null)[] = []
  let now = 0
  let isHidden = false
  let timers: { at: number; fn: () => void; isFrame: boolean }[] = []
  const add = (fn: () => void, ms: number, isFrame: boolean): (() => void) => {
    const timer = { at: now + ms, fn, isFrame }
    timers.push(timer)
    return () => { timers = timers.filter((other) => other !== timer) }
  }
  const clock: HandOffClock = { now: () => now, frame: (fn) => add(fn, FRAME_MS, true), schedule: (fn, ms) => add(fn, ms, false) }
  const stage: HandOffStage = {
    isStill: () => isStill,
    readAngle: () => 90,
    readEye: () => LOADER_EYE,
    draw: () => undefined,
    uncover: () => calls.push(`uncover ${now}`),
    remove: (fades) => calls.push(fades ? 'fade' : 'remove'),
    giveUp: () => calls.push('give up'),
  }
  const guide: GuidePuppet = {
    blink: () => calls.push('blink'),
    awaken: () => calls.push('awaken'),
    getSpot: () => GUIDE_EYE,
    setPose: (pose) => poses.push(pose),
  }
  return {
    handOff: new HandOff(stage, clock),
    guide,
    calls,
    poses,
    hide: () => { isHidden = true },
    advance: (ms) => {
      const end = now + ms
      for (;;) {
        const next = timers.filter(({ at, isFrame }) => at <= end && !(isHidden && isFrame)).sort((a, b) => a.at - b.at)[0]
        if (!next) break
        timers = timers.filter((timer) => timer !== next)
        now = next.at
        next.fn()
      }
      now = end
    },
  }
}

describe('HandOff', () => {
  it('waits for the guide, then moves the eye over to it', () => {
    const { handOff, guide, calls, poses, advance } = setup()
    handOff.start()
    advance(500)
    expect(handOff.getPhase()).toBe('waiting')
    handOff.connect(guide)
    advance(FRAME_MS)
    expect(handOff.getPhase()).toBe('moving')
    expect(poses[0]?.opacity).toBe(0)
    advance(HAND_OFF_MS)
    expect(calls).toEqual([`uncover ${500 + FRAME_MS + STOP_MS}`, 'blink', 'awaken', 'remove'])
    expect(poses[poses.length - 1]).toBeNull()
    expect(handOff.getPhase()).toBe('up')
    advance(60_000)
    expect(calls).toHaveLength(4)
  })

  it('ignores a second start on the way', () => {
    const { handOff, guide, calls, advance } = setup()
    handOff.connect(guide)
    handOff.start()
    advance(600)
    handOff.start()
    advance(5000)
    handOff.start()
    expect(calls).toHaveLength(4)
    expect(handOff.getPhase()).toBe('up')
  })

  it('ends in the same place when the tab goes to the background', () => {
    const { handOff, guide, calls, poses, advance, hide } = setup()
    handOff.connect(guide)
    handOff.start()
    advance(300)
    hide()
    advance(5000)
    expect(calls.map((call) => call.split(' ')[0])).toEqual(['uncover', 'awaken', 'remove'])
    expect(poses[poses.length - 1]).toBeNull()
    expect(handOff.getPhase()).toBe('up')
  })

  it('only cross-fades with reduced motion', () => {
    const { handOff, guide, calls, poses, advance } = setup({ isStill: true })
    handOff.connect(guide)
    handOff.start()
    advance(5000)
    expect(calls).toEqual([`uncover ${FRAME_MS}`, 'fade'])
    expect(poses).toEqual([null])
    expect(handOff.getPhase()).toBe('up')
  })

  it('gives up on a guide that never comes, once, and ignores one that comes after', () => {
    const { handOff, guide, calls, advance } = setup()
    handOff.start()
    advance(GUIDE_WAIT_MS)
    handOff.fail()
    handOff.connect(guide)
    advance(5000)
    expect(calls).toEqual(['give up'])
    expect(handOff.getPhase()).toBe('off')
  })

  it('closes only a welcome that is up, once', () => {
    const { handOff, guide, advance } = setup()
    handOff.connect(guide)
    handOff.start()
    advance(300)
    expect(handOff.close()).toBe(false)
    advance(5000)
    expect(handOff.close()).toBe(true)
    expect(handOff.close()).toBe(false)
    expect(handOff.getPhase()).toBe('closing')
    advance(CLOSING_MS)
    expect(handOff.getPhase()).toBe('off')
  })
})
