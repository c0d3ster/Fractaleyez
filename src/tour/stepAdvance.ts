import { isLogoDragActive } from '../input/logoDrag'

/** How long Next is ignored after a step moved on by itself: a click already on its way would skip the step that just arrived. */
export const NEXT_GUARD_MS = 600

type Watched = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

const PRESS_EVENTS = ['pointerdown', 'pointerup', 'pointercancel', 'blur'] as const
/** What is over as it happens. A slider moved with the keys, or a menu scrolled by a flick, is in use without a press. */
const BRIEF_EVENTS = ['keydown', 'wheel', 'scroll'] as const
/** How often a press that isn't over is looked at again. */
const HELD_POLL_MS = 100

/** When the tour does something by itself: only once the visitor has let go for a while. Also what Next goes through. */
export class StepAdvance {
  private readonly held = new Set<Set<number>>()
  private usedAt = -Infinity
  private movedAt = -Infinity

  /** `isDragging`: a drag that keeps its pointer events to itself. */
  constructor(private readonly isDragging: () => boolean = () => false) {}

  /** Follows the pointers held down in a window (the page, or the pop-out), its keys and its scrolling. */
  watch = (target: Watched): (() => void) => {
    const down = new Set<number>()
    this.held.add(down)
    const use = (): void => {
      this.usedAt = Date.now()
    }
    const follow = (event: Event): void => {
      // A window that loses focus may never hear of the release. An element's blur is not that.
      if (event.type === 'blur') {
        if (event.target === target && down.size > 0) {
          down.clear()
          use()
        }
        return
      }
      const id = 'pointerId' in event && typeof event.pointerId === 'number' ? event.pointerId : 0
      if (event.type === 'pointerdown') down.add(id)
      else if (down.delete(id)) use()
    }
    // Captured, since some controls stop these from going further.
    PRESS_EVENTS.forEach((type) => target.addEventListener(type, follow, true))
    BRIEF_EVENTS.forEach((type) => target.addEventListener(type, use, { capture: true, passive: true }))
    return () => {
      PRESS_EVENTS.forEach((type) => target.removeEventListener(type, follow, true))
      BRIEF_EVENTS.forEach((type) => target.removeEventListener(type, use, true))
      this.held.delete(down)
    }
  }

  /** Goes to the next step `delayMs` from now, or from the end of any press, key or scroll since. Returns how to call it off. */
  after = (delayMs: number, next: () => void): (() => void) =>
    this.wait(Date.now(), delayMs, () => {
      this.movedAt = Date.now()
      next()
    })

  /** Calls `then` once nothing was pressed or scrolled for `quietMs`, in a moment if that is so already. Returns how to call it off. */
  whenQuiet = (quietMs: number, then: () => void): (() => void) => this.wait(-Infinity, quietMs, then)

  /** The Next button. */
  press = (next: () => void): void => {
    if (Date.now() - this.movedAt >= NEXT_GUARD_MS) next()
  }

  private wait = (from: number, delayMs: number, then: () => void): (() => void) => {
    let timer = 0
    const check = (): void => {
      const isHeld = this.isDragging() || [...this.held].some((down) => down.size > 0)
      if (isHeld) this.usedAt = Date.now()
      const rest = Math.max(from, this.usedAt) + delayMs - Date.now()
      if (isHeld || rest > 0) timer = Number(setTimeout(check, isHeld ? HELD_POLL_MS : rest))
      else then()
    }
    timer = Number(setTimeout(check, 0))
    return () => clearTimeout(timer)
  }
}

export const stepAdvance = new StepAdvance(isLogoDragActive)
