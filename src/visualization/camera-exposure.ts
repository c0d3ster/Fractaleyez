// A webcam starts out dark and brightens over its first second or two while it sets its exposure. Whoever shows the camera waits for that.

const SAMPLE_MS = 60
const SAMPLES = 6
// The picture counts as settled when its brightness moved by no more than this over the last samples: a share of it, or a few levels in the dark.
const STEADY_SHARE = 0.06
const STEADY_LEVELS = 3
// The first pictures of many cameras are plain black, which is steady too.
const BLACK_LEVEL = 6
/** A dark room never gets bright, and a flickering one never steady. */
export const MAX_SETTLE_MS = 2000
const WIDTH = 16
const HEIGHT = 9

/** Follows a new camera feed's brightness and says when it has stopped climbing. */
export class ExposureWatch {
  private readonly levels: number[] = []
  private startedAt: number | null = null
  private sampledAt = Number.NEGATIVE_INFINITY

  constructor(private readonly measure: (video: HTMLVideoElement) => number | null = createMeter()) {}

  /** Called once per drawn frame, from the feed's first frame on. */
  isSettled = (video: HTMLVideoElement, now: number): boolean => {
    this.startedAt ??= now
    if (now - this.startedAt >= MAX_SETTLE_MS) return true
    if (now - this.sampledAt < SAMPLE_MS) return false
    this.sampledAt = now
    const level = this.measure(video)
    if (level === null) return true
    this.levels.push(level)
    if (this.levels.length > SAMPLES) this.levels.shift()
    if (this.levels.length < SAMPLES || level < BLACK_LEVEL) return false
    const spread = Math.max(...this.levels) - Math.min(...this.levels)
    return spread <= Math.max(STEADY_LEVELS, level * STEADY_SHARE)
  }
}

/** Measures the average brightness of a tiny copy of the picture, 0 to 255, or null where the page cannot read pixels. */
const createMeter = (): ((video: HTMLVideoElement) => number | null) => {
  let context: CanvasRenderingContext2D | null = null
  return (video) => {
    try {
      if (!context) {
        const canvas = document.createElement('canvas')
        canvas.width = WIDTH
        canvas.height = HEIGHT
        context = canvas.getContext('2d', { willReadFrequently: true })
      }
      if (!context) return null
      context.drawImage(video, 0, 0, WIDTH, HEIGHT)
      const { data } = context.getImageData(0, 0, WIDTH, HEIGHT)
      let sum = 0
      for (let i = 0; i < data.length; i += 4) sum += (data[i] ?? 0) * 0.3 + (data[i + 1] ?? 0) * 0.59 + (data[i + 2] ?? 0) * 0.11
      return sum / (WIDTH * HEIGHT)
    } catch {
      return null
    }
  }
}
