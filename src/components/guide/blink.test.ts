import { describe, expect, it } from 'vitest'

import { AWAKENING, BLINK, BLINK_MAX_WAIT_MS, BLINK_MIN_WAIT_MS, type Blinker, type BlinkClock, createBlinker, openAt } from './blink'

const FRAME_MS = 10
const BLINK_MS = 480

/** A clock advanced by hand, drawing a frame every 10ms. */
const fakeClock = (): BlinkClock & { advance: (ms: number) => void; pending: () => number } => {
  let now = 0
  let timers: { at: number; fn: () => void }[] = []
  const schedule = (fn: () => void, ms: number): (() => void) => {
    const timer = { at: now + ms, fn }
    timers.push(timer)
    return () => { timers = timers.filter((other) => other !== timer) }
  }
  return {
    now: () => now,
    schedule,
    frame: (fn) => schedule(fn, FRAME_MS),
    advance: (ms) => {
      const end = now + ms
      for (;;) {
        const next = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0]
        if (!next) break
        timers = timers.filter((timer) => timer !== next)
        now = next.at
        next.fn()
      }
      now = end
    },
    pending: () => timers.length,
  }
}

const setup = (random = 0): { clock: ReturnType<typeof fakeClock>; opens: number[]; last: () => number | undefined; closings: () => number; blinker: Blinker } => {
  const clock = fakeClock()
  const opens: number[] = []
  const blinker = createBlinker((open) => opens.push(open), clock, () => random)
  return { clock, opens, last: () => opens[opens.length - 1], closings: () => opens.filter((open) => open === 0).length, blinker }
}

describe('openAt', () => {
  it('goes half, closed, half, open at 120ms each for a blink', () => {
    expect([0, 120, 240, 360, 480].map((ms) => openAt(BLINK, ms))).toEqual([1, 0.5, 0, 0.5, 1])
  })

  it('opens wide over 600ms and settles over 300ms for the awakening', () => {
    expect([0, 150, 300, 450, 600, 900].map((ms) => openAt(AWAKENING, ms))).toEqual([0, 0.35, 0.7, 1, 1.15, 1])
  })

  it('moves between keyframes and stays on the last one', () => {
    expect(openAt(BLINK, 60)).toBeCloseTo(0.75)
    expect(openAt(BLINK, 5000)).toBe(1)
    // Eased out: past halfway back at half the time.
    expect(openAt(AWAKENING, 750)).toBeCloseTo(1.15 - 0.15 * 0.75)
  })
})

describe('createBlinker', () => {
  it('blinks on its own after the shortest wait, and again', () => {
    const { clock, opens, closings, blinker } = setup()
    blinker.start()
    clock.advance(BLINK_MIN_WAIT_MS - 1)
    expect(opens).toEqual([])
    clock.advance(1 + BLINK_MS)
    expect(closings()).toBe(1)
    clock.advance(BLINK_MIN_WAIT_MS + BLINK_MS)
    expect(closings()).toBe(2)
  })

  it('waits up to six seconds', () => {
    const { clock, opens, closings, blinker } = setup(1)
    blinker.start()
    clock.advance(BLINK_MAX_WAIT_MS - 1)
    expect(opens).toEqual([])
    clock.advance(1 + BLINK_MS)
    expect(closings()).toBe(1)
  })

  it('blinks on demand and ends open', () => {
    const { clock, last, closings, blinker } = setup()
    blinker.blink()
    clock.advance(BLINK_MS)
    expect(closings()).toBe(1)
    expect(last()).toBe(1)
  })

  it('does not start a blink over one under way', () => {
    const { clock, closings, blinker } = setup()
    blinker.blink()
    clock.advance(200)
    blinker.blink()
    clock.advance(BLINK_MS - 200)
    expect(closings()).toBe(1)
    expect(clock.pending()).toBe(0)
  })

  it('waits anew after a blink on demand', () => {
    const { clock, closings, blinker } = setup()
    blinker.start()
    clock.advance(BLINK_MIN_WAIT_MS - 10)
    blinker.blink()
    clock.advance(BLINK_MS + BLINK_MIN_WAIT_MS - 10)
    expect(closings()).toBe(1)
    clock.advance(10 + BLINK_MS)
    expect(closings()).toBe(2)
  })

  it('closes at once to awaken, cutting off a blink, and ignores a blink meanwhile', () => {
    const { clock, opens, last, blinker } = setup()
    blinker.blink()
    clock.advance(100)
    blinker.awaken()
    expect(last()).toBe(0)
    clock.advance(300)
    expect(last()).toBeCloseTo(0.7)
    blinker.blink()
    clock.advance(300)
    expect(last()).toBeCloseTo(1.15)
    clock.advance(300)
    expect(last()).toBe(1)
    expect(Math.max(...opens)).toBeCloseTo(1.15)
  })

  it('awakened before it starts, still blinks only once at a time', () => {
    const { clock, blinker } = setup()
    blinker.awaken()
    blinker.start()
    expect(clock.pending()).toBe(1)
    clock.advance(900)
    expect(clock.pending()).toBe(1)
  })

  it('shuts slowly and stays shut until it awakens', () => {
    const { clock, last, blinker } = setup()
    blinker.start()
    blinker.shut(900)
    clock.advance(450)
    expect(last()).toBeCloseTo(0.5)
    clock.advance(450)
    expect(last()).toBe(0)
    blinker.blink()
    clock.advance(BLINK_MAX_WAIT_MS + BLINK_MS)
    expect(last()).toBe(0)
    expect(clock.pending()).toBe(0)
    blinker.awaken()
    clock.advance(900)
    expect(last()).toBe(1)
    expect(clock.pending()).toBe(1)
  })

  it('shuts from where a blink has it', () => {
    const { clock, last, blinker } = setup()
    blinker.blink()
    clock.advance(120)
    blinker.shut(900)
    expect(last()).toBeCloseTo(0.5)
  })

  it('stops with the eye open and nothing pending', () => {
    const { clock, last, blinker } = setup()
    blinker.start()
    blinker.blink()
    clock.advance(200)
    blinker.stop()
    expect(last()).toBe(1)
    expect(clock.pending()).toBe(0)
  })
})
