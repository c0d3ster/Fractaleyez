import type { Schedule } from '../mobile/longPress'

// The eye's blink and awakening, kept free of the DOM so they can be tested with a fake clock. Both are lists of keyframes for how far
// open the eye is; whatever draws it gets the value on every frame.

type Ease = (share: number) => number

const linear: Ease = (share) => share
const easeOut: Ease = (share) => 1 - (1 - share) ** 2

export type OpenKeyframe = {
  /** When it is reached, in ms from the start. */
  at: number
  open: number
  /** How it is approached from the one before; linear without it. */
  ease?: Ease
}

const BLINK_FRAME_MS = 120

/** Half, closed, half, open. */
export const BLINK: readonly OpenKeyframe[] = [
  { at: 0, open: 1 },
  { at: BLINK_FRAME_MS, open: 0.5 },
  { at: BLINK_FRAME_MS * 2, open: 0 },
  { at: BLINK_FRAME_MS * 3, open: 0.5 },
  { at: BLINK_FRAME_MS * 4, open: 1 },
]

/** Closed to wide over 600ms, slowing down as it opens (the keyframes are the ease), then back to the logo's own shape. */
export const AWAKENING: readonly OpenKeyframe[] = [
  { at: 0, open: 0 },
  { at: 150, open: 0.35 },
  { at: 300, open: 0.7 },
  { at: 450, open: 1 },
  { at: 600, open: 1.15 },
  { at: 900, open: 1, ease: easeOut },
]

export const BLINK_MIN_WAIT_MS = 3000
export const BLINK_MAX_WAIT_MS = 6000

const durationOf = (keyframes: readonly OpenKeyframe[]): number => keyframes[keyframes.length - 1]?.at ?? 0

/** How far open the eye is `elapsed` ms into `keyframes`. */
export const openAt = (keyframes: readonly OpenKeyframe[], elapsed: number): number => {
  const nextIndex = keyframes.findIndex(({ at }) => at > elapsed)
  const next = keyframes[nextIndex]
  if (!next) return keyframes[keyframes.length - 1]?.open ?? 1
  const last = keyframes[nextIndex - 1]
  if (!last) return next.open
  const share = (elapsed - last.at) / (next.at - last.at)
  return last.open + (next.open - last.open) * (next.ease ?? linear)(share)
}

export type BlinkClock = {
  now: () => number
  schedule: Schedule
  /** Runs `fn` on the next drawn frame; returns the cancel. */
  frame: (fn: () => void) => () => void
}

const browserClock: BlinkClock = {
  now: () => performance.now(),
  schedule: (fn, ms) => {
    const timer = setTimeout(fn, ms)
    return () => clearTimeout(timer)
  },
  frame: (fn) => {
    const request = requestAnimationFrame(fn)
    return () => cancelAnimationFrame(request)
  },
}

export type Blinker = {
  /** Starts blinking on its own, every 3 to 6 seconds. */
  start: () => void
  /** Stops everything, the eye left open. */
  stop: () => void
  /** Blinks now. Does nothing while a blink or the awakening is under way. */
  blink: () => void
  /** Opens from closed, cutting off a blink. The eye is closed at once, before the first frame. */
  awaken: () => void
  /** Closes slowly over `ms`, from however open it is, and stays closed until `awaken`. */
  shut: (ms: number) => void
}

/** Calls `draw` with how far open the eye is, on every frame it moves. */
export const createBlinker = (draw: (open: number) => void, clock: BlinkClock = browserClock, random: () => number = Math.random): Blinker => {
  let running = false
  let isShut = false
  let lastOpen = 1
  let cancelWait: (() => void) | null = null
  let cancelFrame: (() => void) | null = null

  const onOpen = (open: number): void => {
    lastOpen = open
    draw(open)
  }

  const clear = (): void => {
    cancelWait?.()
    cancelFrame?.()
    cancelWait = null
    cancelFrame = null
  }

  // Counted from the end of the last blink, asked for or not, so two never come right after each other.
  const wait = (): void => {
    if (!running || isShut) return
    cancelWait = clock.schedule(() => play(BLINK), BLINK_MIN_WAIT_MS + random() * (BLINK_MAX_WAIT_MS - BLINK_MIN_WAIT_MS))
  }

  const play = (keyframes: readonly OpenKeyframe[]): void => {
    clear()
    const startedAt = clock.now()
    const step = (): void => {
      const elapsed = clock.now() - startedAt
      onOpen(openAt(keyframes, elapsed))
      if (elapsed < durationOf(keyframes)) {
        cancelFrame = clock.frame(step)
        return
      }
      cancelFrame = null
      wait()
    }
    step()
  }

  return {
    start: () => {
      if (running) return
      running = true
      if (!cancelFrame) wait()
    },
    stop: () => {
      running = false
      clear()
      onOpen(1)
    },
    blink: () => {
      if (!cancelFrame && !isShut) play(BLINK)
    },
    awaken: () => {
      isShut = false
      play(AWAKENING)
    },
    shut: (ms) => {
      isShut = true
      play([{ at: 0, open: lastOpen }, { at: ms, open: 0 }])
    },
  }
}
