// The hand-off from the loading screen to the eye guide, as a function of time and free of the DOM so it can be tested. The spinning eye
// stops facing the viewer while the title goes (0 to 700ms), then it moves to the guide's place as the black fades (700 to 1300ms). The
// guide's SVG eye takes over from the loader's in the last moment of the stop, while the two look the same.

export const SPIN_MS = 4800
export const STOP_MS = 700
export const HAND_OFF_MS = 1300
/** The guide's blink closes 240ms in, so it is shut when the awakening, which starts from shut, takes over. */
export const BLINK_AT_MS = HAND_OFF_MS - 240
const SWAP_AT_MS = 640
/** The loader's eye leans back this far (loader-spin in loader.css). */
export const TILT_DEG = -8
/** Up to this far past the front, the eye swings back instead of going around once more. */
const SWING_BACK_DEG = 30

/** How far `elapsed` is from `from` to `to`, 0 to 1. */
export const share = (elapsed: number, from: number, to: number): number => Math.max(0, Math.min(1, (elapsed - from) / (to - from)))
export const smooth = (t: number): number => t * t * (3 - 2 * t)
const mix = (from: number, to: number, t: number): number => from + (to - from) * t

/** An eye on the page: its middle and width, in px. */
export type EyeSpot = { x: number; y: number; width: number }

export type HandOffLook = {
  /** How far around the loader's eye is; it ends on a whole turn. */
  spinDeg: number
  /** The title and whatever is under the eye. */
  titleOpacity: number
  /** The guide's eye, drawn over the loader's. At 1 the loader's can go. */
  guideOpacity: number
  /** The loader's black. */
  blackOpacity: number
  /** How far the eye is from the loader's place (0) to the guide's (1). */
  travel: number
  tiltDeg: number
}

/** It keeps the speed it spins at and slows down from there, reaching the front with none left. */
const spinAt = (startDeg: number, t: number): number => {
  const past = ((startDeg % 360) + 360) % 360
  const left = past <= SWING_BACK_DEG ? -past : 360 - past
  const glide = (360 / SPIN_MS) * STOP_MS
  return past + glide * t * (1 - t) ** 2 + left * smooth(t)
}

/** How everything looks `elapsed` ms in, for an eye that was at `startDeg` when it began. */
export const handOffLook = (elapsed: number, startDeg: number): HandOffLook => {
  const stop = share(elapsed, 0, STOP_MS)
  const travel = smooth(share(elapsed, STOP_MS, HAND_OFF_MS))
  return {
    spinDeg: spinAt(startDeg, stop),
    titleOpacity: 1 - stop,
    guideOpacity: share(elapsed, SWAP_AT_MS, STOP_MS),
    blackOpacity: 1 - travel,
    travel,
    tiltDeg: mix(TILT_DEG, 0, travel),
  }
}

/** How the guide's eye is drawn, against its own place. */
export type EyePose = { x: number; y: number; scale: number; tiltDeg: number; opacity: number }

/** The guide's eye on its way from the loader's (`from`) to its own place (`to`). */
export const eyePose = ({ travel, tiltDeg, guideOpacity }: HandOffLook, from: EyeSpot, to: EyeSpot): EyePose => ({
  x: (from.x - to.x) * (1 - travel),
  y: (from.y - to.y) * (1 - travel),
  scale: to.width > 0 ? mix(from.width / to.width, 1, travel) : 1,
  tiltDeg,
  opacity: guideOpacity,
})
