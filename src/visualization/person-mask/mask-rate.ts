const WINDOW_MS = 2000
// Too short a stretch to call a rate.
const MIN_MS = 1000

/** Masks a second over the last two seconds. Time is counted per drawn frame, so it needs no clock and a hidden tab leaves it alone. */
export class MaskRate {
  private elapsedMs = 0
  private shownAt: number[] = []

  /** Call once per drawn frame while masks are being made. */
  step = (deltaTime: number, isNewMask: boolean): void => {
    this.elapsedMs += Math.min(deltaTime, WINDOW_MS)
    if (isNewMask) this.shownAt.push(this.elapsedMs)
    this.shownAt = this.shownAt.filter((at) => at > this.elapsedMs - WINDOW_MS)
  }

  /** Null until there has been a second to count over. */
  get = (): number | null =>
    this.elapsedMs < MIN_MS ? null : (this.shownAt.length * 1000) / Math.min(this.elapsedMs, WINDOW_MS)

  reset = (): void => {
    this.elapsedMs = 0
    this.shownAt = []
  }
}
