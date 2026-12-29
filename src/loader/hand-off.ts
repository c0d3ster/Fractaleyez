import { BLINK_AT_MS, type EyePose, eyePose, type EyeSpot, HAND_OFF_MS, type HandOffLook, handOffLook, STOP_MS } from './hand-off-look'

/** What the hand-off asks of the eye guide. EyeGuide's ref is one. */
export type GuidePuppet = {
  blink: () => void
  awaken: () => void
  /** Where its eye belongs. */
  getSpot: () => EyeSpot
  /** Draws its eye elsewhere; null puts it back. */
  setPose: (pose: EyePose | null) => void
}

/** What the hand-off asks of the loading screen. */
export type HandOffStage = {
  /** With reduced motion there is only a cross-fade. */
  isStill: () => boolean
  /** How far around the spinning eye is, in degrees. */
  readAngle: () => number
  readEye: () => EyeSpot
  draw: (look: HandOffLook) => void
  /** The visual is about to show. */
  uncover: () => void
  /** Takes the loading screen away: at once, or with its fade. */
  remove: (fades: boolean) => void
  /** There is no guide to hand off to. */
  giveUp: () => void
}

export type HandOffClock = {
  now: () => number
  /** Both return the cancel. */
  frame: (fn: () => void) => () => void
  schedule: (fn: () => void, ms: number) => () => void
}

const browserClock: HandOffClock = {
  now: () => performance.now(),
  frame: (fn) => {
    const request = window.requestAnimationFrame(fn)
    return () => window.cancelAnimationFrame(request)
  },
  schedule: (fn, ms) => {
    const timer = window.setTimeout(fn, ms)
    return () => window.clearTimeout(timer)
  },
}

/** off: no welcome. waiting: chosen, the guide is still mounting. moving: the 1.3 seconds. up: the guide speaks. closing: answered, fading out. */
export type WelcomePhase = 'off' | 'waiting' | 'moving' | 'up' | 'closing'

/** How long the guide's chunks may take after the click before the visitor lands in free play without it. */
export const GUIDE_WAIT_MS = 8000
/** As long as the fade in TourWelcome.css. */
export const CLOSING_MS = 400
/** Frames stop in a hidden tab and timers don't, so a timer ends the hand-off when the frames haven't. */
const LATE_MS = 200

/** Runs the hand-off from the loading screen to the eye guide, which lives in the UI chunk and connects once it is mounted. */
export class HandOff {
  private phase: WelcomePhase = 'off'
  private guide: GuidePuppet | null = null
  private isUncovered = false
  private cancels: (() => void)[] = []
  private readonly listeners = new Set<() => void>()

  constructor(private readonly stage: HandOffStage, private readonly clock: HandOffClock = browserClock) {}

  getPhase = (): WelcomePhase => this.phase

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** The tour was chosen. Only the first call counts. */
  start = (): void => {
    if (this.phase !== 'off') return
    this.cancels = [this.clock.schedule(this.fail, GUIDE_WAIT_MS)]
    this.setPhase('waiting')
    if (this.guide) this.run()
  }

  /** The guide mounted, or with null went away. A ref callback. */
  connect = (guide: GuidePuppet | null): void => {
    this.guide = guide
    if (guide && this.phase === 'waiting') this.run()
  }

  /** The guide can't come. */
  fail = (): void => {
    if (this.phase !== 'waiting') return
    this.cancel()
    this.stage.giveUp()
  }

  /** The welcome was answered. False when there is none to answer. */
  close = (): boolean => {
    if (this.phase !== 'up') return false
    this.setPhase('closing')
    this.cancels = [this.clock.schedule(this.cancel, CLOSING_MS)]
    return true
  }

  /** Stops wherever it is. */
  cancel = (): void => {
    this.stop()
    this.setPhase('off')
  }

  private run = (): void => {
    this.stop()
    const isStill = this.stage.isStill()
    const finish = (): void => this.finish(isStill)
    this.cancels = [this.clock.schedule(finish, HAND_OFF_MS + LATE_MS)]
    // From the next frame, when the guide has its place.
    this.cancels.push(this.clock.frame(isStill ? finish : this.move))
  }

  private move = (): void => {
    const startedAt = this.clock.now()
    const startDeg = this.stage.readAngle()
    let hasBlinked = false
    const step = (): void => {
      const elapsed = this.clock.now() - startedAt
      if (elapsed >= HAND_OFF_MS) {
        this.finish(false)
        return
      }
      this.cancels.push(this.clock.frame(step))
      const look = handOffLook(elapsed, startDeg)
      if (this.guide) this.guide.setPose(eyePose(look, this.stage.readEye(), this.guide.getSpot()))
      this.stage.draw(look)
      if (elapsed >= STOP_MS) this.uncover()
      if (elapsed < BLINK_AT_MS || hasBlinked) return
      hasBlinked = true
      this.guide?.blink()
    }
    step()
    this.setPhase('moving')
  }

  private finish = (fades: boolean): void => {
    this.stop()
    this.uncover()
    this.guide?.setPose(null)
    if (!fades) this.guide?.awaken()
    this.stage.remove(fades)
    this.setPhase('up')
  }

  private uncover = (): void => {
    if (this.isUncovered) return
    this.isUncovered = true
    this.stage.uncover()
  }

  private stop = (): void => {
    this.cancels.forEach((cancel) => cancel())
    this.cancels = []
  }

  private setPhase = (phase: WelcomePhase): void => {
    if (phase === this.phase) return
    this.phase = phase
    this.listeners.forEach((listener) => listener())
  }
}
