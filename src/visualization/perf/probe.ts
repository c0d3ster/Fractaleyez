import { LongRunLog, LongRunReport } from './long-run'
import { PerfProbe, ProbeSummary } from './perf-probe'
import { startupTimeline, StartupReport } from './startup'

const STORAGE_KEY = 'perfProbe'

/** What `window.perfProbe` offers the benchmark scripts. */
export type PerfProbeControls = {
  enable: () => void
  disable: () => void
  reset: () => void
  summary: () => ProbeSummary
  /** When each loading stage happened and how long the heavy steps took (see startup.ts); works with the probe off too. */
  startup: () => StartupReport
  /** A row a minute since the probe went on: mask rate, JS heap and three.js counts (see long-run.ts). */
  longRun: () => LongRunReport | null
}

// On with `?perf=1` in the address, or `localStorage.perfProbe = '1'`; the benchmark scripts can also call `window.perfProbe.enable()`.
const wantsProbe = (): boolean => {
  try {
    return new URLSearchParams(window.location.search).get('perf') === '1' || window.localStorage.getItem(STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

// Often enough to catch the heap soon after the browser has cleaned it up.
const LONG_RUN_READ_MS = 5000

/** The page's one probe. Off unless asked for; see `PerfProbe`. */
export const perfProbe = new PerfProbe()

let longRun: LongRunLog | null = null
let longRunTimer: ReturnType<typeof setInterval> | undefined

const startLongRun = (): void => {
  if (longRunTimer !== undefined) return
  const log = new LongRunLog(performance.now())
  longRun = log
  let countBefore = perfProbe.getCount('people.masks')
  longRunTimer = setInterval(() => {
    const count = perfProbe.getCount('people.masks')
    // A reset of the probe starts the count over.
    const masks = count < countBefore ? count : count - countBefore
    countBefore = count
    log.add(performance.now(), { masks, heapBytes: performance.memory?.usedJSHeapSize ?? null, gauges: perfProbe.readGauges() })
  }, LONG_RUN_READ_MS)
}

const stopLongRun = (): void => {
  clearInterval(longRunTimer)
  longRunTimer = undefined
}

if (typeof window !== 'undefined') {
  window.perfProbe = {
    enable: () => {
      perfProbe.enable()
      perfProbe.watchWindow('page', window)
      startLongRun()
    },
    disable: () => {
      perfProbe.disable()
      stopLongRun()
    },
    reset: perfProbe.reset,
    summary: perfProbe.summary,
    startup: startupTimeline.report,
    longRun: () => longRun?.report() ?? null,
  }
  if (wantsProbe()) window.perfProbe.enable()
}
