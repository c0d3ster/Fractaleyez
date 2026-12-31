/** How long Next is ignored after a step moved on by itself: a click already on its way would skip the step that just arrived. */
export const NEXT_GUARD_MS = 600

type Watched = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

const PRESS_EVENTS = ['pointerdown', 'pointerup', 'pointercancel', 'blur'] as const

/** When the tour moves on: by itself once a step is done and the visitor has let go, or with Next. */
export class StepAdvance {
  private readonly held = new Set<Set<number>>()
  private releasedAt = -Infinity
  private movedAt = -Infinity

  /** Follows the pointers held down in a window (the page, or the pop-out). */
  watch = (target: Watched): (() => void) => {
    const down = new Set<number>()
    this.held.add(down)
    const release = (): void => {
      this.releasedAt = Date.now()
    }
    const follow = (event: Event): void => {
      // A window that loses focus may never hear of the release. An element's blur is not that.
      if (event.type === 'blur') {
        if (event.target === target && down.size > 0) {
          down.clear()
          release()
        }
        return
      }
      const id = 'pointerId' in event && typeof event.pointerId === 'number' ? event.pointerId : 0
      if (event.type === 'pointerdown') down.add(id)
      else if (down.delete(id)) release()
    }
    // Captured, since some controls stop these from going further.
    PRESS_EVENTS.forEach((type) => target.addEventListener(type, follow, true))
    return () => {
      PRESS_EVENTS.forEach((type) => target.removeEventListener(type, follow, true))
      this.held.delete(down)
    }
  }

  /** Calls `next` once `delayMs` has passed, counted again from the release of any press. Returns how to call it off. */
  after = (delayMs: number, next: () => void): (() => void) => {
    const from = Date.now()
    let timer = 0
    const check = (): void => {
      const isHeld = [...this.held].some((down) => down.size > 0)
      const rest = isHeld ? delayMs : Math.max(from, this.releasedAt) + delayMs - Date.now()
      if (rest > 0) {
        timer = Number(setTimeout(check, rest))
        return
      }
      this.movedAt = Date.now()
      next()
    }
    timer = Number(setTimeout(check, delayMs))
    return () => clearTimeout(timer)
  }

  /** The Next button. */
  press = (next: () => void): void => {
    if (Date.now() - this.movedAt >= NEXT_GUARD_MS) next()
  }
}

export const stepAdvance = new StepAdvance()
