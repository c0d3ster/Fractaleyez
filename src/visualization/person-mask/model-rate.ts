const WINDOW_MS = 1000
// The first masks run while the model and the GPU are still warming up, so they say nothing about how fast it is.
const WARM_UP_MS = 3000
// Time is counted per drawn frame, at most this much each, so a hidden tab is not taken for a slow model.
const MAX_STEP_MS = 250

// The times inside the window, and the one before it that its first interval starts from.
const keepWindow = (times: readonly number[], now: number): number[] => times.filter((_, i) => (times[i + 1] ?? Infinity) > now - WINDOW_MS)

/** What Auto quality is told: masks a second, 'unknown' while a region is in use but its rate cannot be told, or null with none in use. */
export type MaskReading = number | 'unknown' | null

/**
 * How many masks a second the model can make, for Auto quality to judge. Unlike `MaskRate`, which counts what is shown, it does not blame
 * the model for a slow camera: with a mask for every camera picture the rate is Infinity, since only the camera limits it.
 */
export class ModelRate {
  private now = 0
  private startedAt: number | null = null
  private pictures: number[] = []
  private masks: number[] = []

  /** Call once per drawn frame while masks are being made. */
  step = (deltaTime: number, isNewPicture: boolean, isNewMask: boolean): void => {
    this.now += Math.min(deltaTime, MAX_STEP_MS)
    if (isNewPicture) this.pictures.push(this.now)
    if (isNewMask) {
      this.startedAt ??= this.now
      this.masks.push(this.now)
    }
    this.pictures = keepWindow(this.pictures, this.now)
    this.masks = keepWindow(this.masks, this.now)
  }

  /** Null until the model has warmed up. */
  get = (): number | null => {
    const first = this.masks[0]
    const last = this.masks.at(-1)
    if (first === undefined || last === undefined || this.startedAt === null || this.now - this.startedAt < WARM_UP_MS) return null
    // One picture of slack, for the one being worked on.
    if (this.masks.length >= this.pictures.length - 1) return Infinity
    const intervals = this.masks.length - 1
    const steady = intervals > 0 ? intervals / (last - first) : Infinity
    // What the rate would be if the next mask came right now, so a stall shows before that mask does.
    const atMost = (intervals + 1) / (this.now - first)
    return Math.min(steady, atMost) * 1000
  }

  reset = (): void => {
    this.now = 0
    this.startedAt = null
    this.pictures = []
    this.masks = []
  }
}
