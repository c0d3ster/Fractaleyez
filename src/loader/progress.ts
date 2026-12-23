import type { RegionsState } from '../visualization/person-mask'

// How far the bar goes for the download; starting the model and the camera, which report nothing, take the rest.
const DOWNLOAD_SHARE = 0.85
const STARTING_SHARE = 0.97
// How quickly it closes in on where it should be (time constants). Starting takes a few seconds, so it creeps toward its end meanwhile.
const DOWNLOAD_MS = 300
const STARTING_MS = 1800
const DONE_MS = 220
const COMPLETE = 0.995
// Until a download has had this long to begin, starting barely moves the bar, or it would run ahead of the download and then sit still.
const UNDECIDED_MS = 800
const UNDECIDED_SHARE = 0.04

type LoaderStage = Pick<RegionsState, 'phase' | 'percent'> & { isDone: boolean }

const goalOf = ({ phase, percent, isDone }: LoaderStage, isUndecided: boolean): { share: number; easeMs: number } => {
  if (isDone) return { share: 1, easeMs: DONE_MS }
  if (phase === 'downloading') return { share: (percent / 100) * DOWNLOAD_SHARE, easeMs: DOWNLOAD_MS }
  if (isUndecided) return { share: UNDECIDED_SHARE, easeMs: DOWNLOAD_MS }
  return { share: STARTING_SHARE, easeMs: STARTING_MS }
}

/** The loading screen's progress, from 0 to 1. It moves smoothly and never goes back, whatever order the stages come in. */
export class LoaderProgress {
  private value = 0
  private elapsedMs = 0
  private hasDownloaded = false

  step = (stage: LoaderStage, deltaMs: number): number => {
    if (stage.phase === 'downloading') this.hasDownloaded = true
    const { share, easeMs } = goalOf(stage, !this.hasDownloaded && this.elapsedMs < UNDECIDED_MS)
    this.elapsedMs += deltaMs
    const next = this.value + (share - this.value) * (1 - Math.exp(-Math.max(0, deltaMs) / easeMs))
    this.value = stage.isDone && next >= COMPLETE ? 1 : Math.max(this.value, next)
    return this.value
  }
}
