import type { ProbeSummary } from './perf-probe'

// Long enough to steady a slow phone's few masks a second.
const WINDOW_MS = 5000

export type MaskReadoutInput = {
  phase: string
  message: string | null
  elapsedMs: number
  summary: Pick<ProbeSummary, 'counters' | 'latencies'>
  fps: number
  quality: string
  /** Which people model runs. */
  model: string
}

const inMs = (value: number | undefined): string => (value === undefined ? '-' : `${Math.round(value)} ms`)

/** What the readout says about the last few seconds, a line each. */
export const maskReadoutLines = ({ phase, message, elapsedMs, summary: { counters, latencies }, fps, quality, model }: MaskReadoutInput): string[] => {
  const masks = counters['people.masks'] ?? 0
  return [
    `Masks a second: ${((masks * 1000) / elapsedMs).toFixed(1)}`,
    `Model: ${model}, each mask ${inMs(latencies['people.model']?.p50)}`,
    `Picture is behind by: ${inMs(latencies['people.lag']?.p50)}`,
    `Visuals: ${Math.round(fps)} fps, ${quality}`,
    `People: ${message ?? phase}`,
  ]
}

/**
 * `?masks=1` in the address: how fast the people model runs on this device, written over the visual, for phones, which have no console.
 * It takes no touches. The numbers are of the last five seconds, so one taken a minute in shows what a warm phone does.
 */
export const startMaskReadout = (readPeople: () => { phase: string; message: string | null; model: string }): void => {
  const { perfProbe } = window
  if (!perfProbe) return
  perfProbe.enable()
  const box = document.createElement('pre')
  Object.assign(box.style, {
    position: 'fixed',
    top: 'calc(env(safe-area-inset-top) + 48px)',
    left: '8px',
    margin: '0',
    padding: '8px 10px',
    font: '13px/1.5 monospace',
    color: '#fff',
    background: 'rgba(0, 0, 0, .7)',
    borderRadius: '6px',
    zIndex: '2147483646',
    pointerEvents: 'none',
  })
  box.textContent = 'Turn a people region on. Numbers come every 5 seconds.'
  document.body.appendChild(box)
  let startedAt = performance.now()
  perfProbe.reset()
  window.setInterval(() => {
    const now = performance.now()
    const perf = window.getPerfData?.()
    box.textContent = maskReadoutLines({ ...readPeople(), elapsedMs: now - startedAt, summary: perfProbe.summary(), fps: perf?.fps ?? 0, quality: perf?.quality.tier ?? '' }).join('\n')
    startedAt = now
    perfProbe.reset()
  }, WINDOW_MS)
}
