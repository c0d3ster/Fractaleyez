import React, { useEffect, useRef, useState } from 'react'
import { useConfigContext } from '../config/context/ConfigProvider'
import { useInfo } from '../config/info/info'
import './PerfHud.css'
import { subscribeUiTick } from '../../utils/uiTicker'
import type { LagEstimate } from '../../audioanalysis/lag-estimate'
import type { LagMeasurement } from '../../audioanalysis/lag-probe'
import { AUTO_SLOW_FOR_MS, isQualitySetting, QUALITY_LABELS, QUALITY_SETTINGS, SMOOTH_GOOD_MS } from '../../config/quality.config'
import type { QualityStatus } from '../../visualization/quality-controller'
import type { AutoDiagnostics, FrameDiagnostics } from '../../visualization/quality-governor'
import { STUTTER_MS, STUTTER_WINDOW_MS, type StutterSummary } from '../../visualization/stutter-monitor'

type PerfData = {
  fps: number
  frameMs: number
  lag?: { estimate: LagEstimate; measurement: LagMeasurement | null; measuring: boolean }
  quality?: QualityStatus
  stutters?: { display: StutterSummary; video: StutterSummary }
}

const PERF_UPDATE_INTERVAL_MS = 250
// The panel shows one stutter count by default; clicking its title switches to the debugging rows, and the choice is kept.
const DEBUG_STORAGE_KEY = 'perfHudDebug'

const readDebug = (): boolean => {
  try {
    return window.localStorage.getItem(DEBUG_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

const writeDebug = (on: boolean): void => {
  try {
    window.localStorage.setItem(DEBUG_STORAGE_KEY, on ? '1' : '0')
  } catch {
    // Storage can be blocked; the panel still works, it just forgets the choice.
  }
}

const perfSourceWindow = (): Window => window.opener ?? window

// A fixed setting reads as its tier; Auto also says which tier it has settled on, e.g. "Auto (Balanced)".
const qualityLabel = ({ setting, tier }: QualityStatus): string =>
  setting === 'auto' ? `${QUALITY_LABELS.auto} (${QUALITY_LABELS[tier]})` : QUALITY_LABELS[tier]

const seconds = (ms: number): string => (ms / 1000).toFixed(1)
const oneDecimal = (value: number): string => value.toFixed(1)

type HudRowProps = { text: string; children: React.ReactNode }

// One row of the panel; what it says about itself shows in the info strip (or as a tooltip where there is no strip).
const HudRow = ({ text, children }: HudRowProps): React.ReactElement => {
  const info = useInfo()
  return <div className='perf-hud-row' {...info(text)}>{children}</div>
}

type QualityRowProps = { status: QualityStatus }

// The tier being drawn, and a dropdown to change it (the same setting as the account page's). Signed out it is kept in this browser.
const QualityRow = ({ status }: QualityRowProps): React.ReactElement => {
  const { updateUserSettings } = useConfigContext()
  const onChange = (event: React.ChangeEvent<HTMLSelectElement>): void => {
    const { value } = event.currentTarget
    if (isQualitySetting(value)) updateUserSettings({ quality: value })
  }
  return (
    <HudRow text='The quality tier being drawn, and where to change it. Auto picks it from how smooth the frames are; the tier in brackets is the one it is on now.'>
      <span className='perf-hud-key'>Quality</span>
      <select className='perf-hud-select' aria-label='Quality' value={status.setting} onChange={onChange}>
        {QUALITY_SETTINGS.map((setting) => (
          <option key={setting} value={setting}>{setting === status.setting ? qualityLabel(status) : QUALITY_LABELS[setting]}</option>
        ))}
      </select>
    </HudRow>
  )
}

type StutterRowProps = { label: string; summary: StutterSummary; hint: string }

// How many gaps over the threshold the last minute had, and the worst one: one short line.
const StutterRow = ({ label, summary, hint }: StutterRowProps): React.ReactElement => (
  <HudRow text={hint}>
    <span className='perf-hud-key'>{label}</span>
    <div className='perf-hud-metric'>
      <span className={summary.count > 0 ? 'perf-hud-value perf-hud-value--warn' : 'perf-hud-value'}>{summary.count}</span>
      {summary.count > 0 ? <span className='perf-hud-frame-ms'> · {Math.round(summary.worstMs)} ms</span> : null}
    </div>
  </HudRow>
)

type LagRowProps = { estimate: LagEstimate; measurement: LagMeasurement | null }

// What the Lag figure is made of, for the hover text: short, one idea a line.
const lagBreakdown = ({ detectorMs, calibrated, waitMs, workMs, displayMs }: LagEstimate): string => [
  'Sound reaching the audio engine to the screen, not counting the mic, sound card or monitor.',
  `Beat detector ${oneDecimal(detectorMs)} ms (${calibrated ? 'measured here' : 'typical for this mode'}) + frame wait ${oneDecimal(waitMs)} + drawing ${oneDecimal(workMs)} + display ${oneDecimal(displayMs)}.`,
].join('\n')

const calibrationNote = (measurement: LagMeasurement | null, calibrated: boolean): string => {
  if (measurement) return `\n${measurement.saved ? 'Calibrated' : 'Checked'} at ${new Date(measurement.measuredAt).toLocaleTimeString()}.`
  return calibrated ? '' : '\nCalibrate lag in the debug view measures it here.'
}

// The live estimate, marked with a tilde until the beat detector's delay has been measured for this setup.
const LagRow = ({ estimate, measurement }: LagRowProps): React.ReactElement => (
  <HudRow text={`${lagBreakdown(estimate)}${calibrationNote(measurement, estimate.calibrated)}`}>
    <span className='perf-hud-key'>Lag</span>
    <span className='perf-hud-value'>{`${estimate.calibrated ? '' : '~'}${oneDecimal(estimate.totalMs)} ms`}</span>
  </HudRow>
)

type SoundcheckRowProps = { measuring: boolean; heardNothing: boolean; onMeasure: () => void }

const SoundcheckRow = ({ measuring, heardNothing, onMeasure }: SoundcheckRowProps): React.ReactElement => (
  <HudRow text='Times 10 silent test clicks from the audio input to a beat on screen, to make Lag exact. Takes about 9 seconds and pulses the visuals: run it somewhere quiet, and again after changing the bands or Threshold.'>
    <span className='perf-hud-key'>Lag test</span>
    <button type='button' className='perf-hud-button' disabled={measuring} onClick={onMeasure}>
      {measuring ? 'Listening…' : heardNothing ? 'No beat heard, retry' : 'Calibrate'}
    </button>
  </HudRow>
)

type SmoothRowProps = { quality: QualityStatus }

// What Auto is waiting for, for the hover text: how long until it may try a higher tier.
const climbHint = (auto: AutoDiagnostics | null): string => {
  if (!auto) return ''
  if (auto.retryInMs > 0) return ` Auto may try a higher tier again in ${seconds(auto.retryInMs)} s.`
  if (auto.probationLeftMs > 0) return ` Auto is trying a higher tier and watching it for ${seconds(auto.probationLeftMs)} s more.`
  return ''
}

const smoothTone = (loading: boolean, ms: number): string => {
  if (loading) return 'perf-hud-value--muted'
  if (ms >= SMOOTH_GOOD_MS) return 'perf-hud-value--good'
  if (ms <= -AUTO_SLOW_FOR_MS) return 'perf-hud-value--bad'
  return ms < 0 ? 'perf-hud-value--warn' : ''
}

// How long the page has been smooth, or minus how long it has been struggling; a dash while something loads.
const SmoothRow = ({ quality }: SmoothRowProps): React.ReactElement => {
  const { loading, ms, reasons } = quality.smooth
  const loadingHint = reasons.length > 0
    ? `Loading ${reasons.join(', ')}: frame times are not judged until it is done.`
    : 'Settling after a resize, a tab change or a tier change: frame times are not judged for a moment.'
  const title = loading
    ? loadingHint
    : `How long frames have run without slow frames or dropped video, green from ${SMOOTH_GOOD_MS / 1000} s. Negative is how long they have been slow; Auto steps down at ${AUTO_SLOW_FOR_MS / 1000} s.${climbHint(quality.auto)}`
  return (
    <HudRow text={title}>
      <span className='perf-hud-key'>Smooth</span>
      <span className={`perf-hud-value ${smoothTone(loading, ms)}`.trim()}>{loading ? '—' : `${ms < 0 ? '-' : ''}${seconds(Math.abs(ms))} s`}</span>
    </HudRow>
  )
}

type FramesRowProps = { frames: FrameDiagnostics }

// The last half second's frame times, whatever the setting: a fixed tier is measured too, and Smooth is judged from these.
const FramesRow = ({ frames: { frameMs, p95Ms, slowAboveMs, roughAboveMs } }: FramesRowProps): React.ReactElement => (
  <HudRow text={`Typical and worst frame times over the last half second. It counts as slow above ${oneDecimal(slowAboveMs)} ms typical or ${oneDecimal(roughAboveMs)} ms worst.`}>
    <span className='perf-hud-key'>Frames</span>
    <span className='perf-hud-value'>{frameMs === null || p95Ms === null ? '—' : `${oneDecimal(frameMs)} / ${oneDecimal(p95Ms)} ms`}</span>
  </HudRow>
)

type AutoRowsProps = { auto: AutoDiagnostics }

// What decides Auto's next move, live, one short line each; the hover text says what each number means.
const AutoRows = ({ auto }: AutoRowsProps): React.ReactElement => {
  const { lastChange } = auto
  return (
    <>
      <HudRow text='The last time Auto changed tier, and how long ago'>
        <span className='perf-hud-key'>Last</span>
        <span className='perf-hud-value'>{lastChange ? `${QUALITY_LABELS[lastChange.from]} → ${QUALITY_LABELS[lastChange.to]} · ${Math.round(lastChange.agoMs / 1000)} s` : '—'}</span>
      </HudRow>
      <HudRow text='Why Auto made that change: slow = median / 95th percentile frame time, clean = time with no slow frames or dropped video, masks = how many times a second the person mask was updated'>
        <span className='perf-hud-key'>Why</span>
        <span className='perf-hud-value'>{lastChange ? lastChange.reason : '—'}</span>
      </HudRow>
    </>
  )
}

type PerfHudProps = {
  /** The expanded view's bottom bar: the rows in one line, and the debugging rows in a panel that opens above it. */
  bar?: boolean
}

export const PerfHud = ({ bar = false }: PerfHudProps): React.ReactElement => {
  const info = useInfo()
  const [perf, setPerf] = useState<PerfData>({ fps: 0, frameMs: 0 })
  const [debug, setDebug] = useState(readDebug)
  const [asking, setAsking] = useState(false)
  const [heardNothing, setHeardNothing] = useState(false)
  const wrapperRef = useRef<HTMLDivElement>(null)

  const toggleDebug = (): void => {
    setDebug((on) => {
      writeDebug(!on)
      return !on
    })
  }

  const measureLag = (): void => {
    setAsking(true)
    setHeardNothing(false)
    const measure = perfSourceWindow().measureBeatLag
    void (measure ? measure() : Promise.resolve(null))
      .then((result) => setHeardNothing(result === null))
      .catch(() => setHeardNothing(true))
      .finally(() => setAsking(false))
  }

  useEffect(() => {
    let lastUpdateAt = 0
    const tick = (now: number): void => {
      // The readout is a rolling median that doesn't change as fast as the shared UI tick.
      if (now - lastUpdateAt < PERF_UPDATE_INTERVAL_MS) return
      lastUpdateAt = now
      const data = perfSourceWindow().getPerfData?.()
      if (data) setPerf(data)
    }
    return subscribeUiTick(tick, wrapperRef.current)
  }, [])

  const windowLabel = `${STUTTER_WINDOW_MS / 1000} s`
  const stutterDebugRows = perf.stutters ? (
    <>
      <StutterRow
        label={`Video >${STUTTER_MS}`}
        summary={perf.stutters.video}
        hint={`Gaps over ${STUTTER_MS} ms between video frames in the last ${windowLabel}, then the longest. A frame normally arrives every 33 to 50 ms.`}
      />
      <StutterRow
        label={`Screen >${STUTTER_MS}`}
        summary={perf.stutters.display}
        hint={`Times the whole page froze for over ${STUTTER_MS} ms in the last ${windowLabel}, then the longest. A screen frame is 4 to 17 ms.`}
      />
    </>
  ) : null
  const soundcheck = <SoundcheckRow measuring={asking || (perf.lag?.measuring ?? false)} heardNothing={heardNothing} onMeasure={measureLag} />

  return (
    <div className={`perf-hud-wrapper${bar ? ' perf-hud-wrapper--bar' : ''}${bar && debug ? ' perf-hud-wrapper--debug' : ''}`} ref={wrapperRef}>
      <button
        type='button'
        className={`perf-hud-label perf-hud-label--toggle${bar ? ' perf-hud-label--bar' : ''}`}
        aria-pressed={debug}
        {...info(debug ? 'Back to the short list' : 'Show the debugging rows')}
        onClick={toggleDebug}
      >
        {bar ? (debug ? 'Debug ▾' : 'Debug ▴') : debug ? 'Performance · debug' : 'Performance'}
      </button>
      <div className='perf-hud-panel'>
        <HudRow text='Frames drawn per second and the time between them. Saver, Balanced and Quality cap it, so it shows the cap there.'>
          <span className='perf-hud-key'>FPS</span>
          <div className='perf-hud-metric'>
            <span className='perf-hud-value'>{perf.fps}</span>
            {perf.frameMs > 0 ? (
              <span className='perf-hud-frame-ms'> · {perf.frameMs} ms</span>
            ) : null}
          </div>
        </HudRow>
        {perf.quality ? <QualityRow status={perf.quality} /> : null}
        {debug && !bar && perf.quality ? <FramesRow frames={perf.quality.frames} /> : null}
        {debug && !bar && perf.quality?.auto ? <AutoRows auto={perf.quality.auto} /> : null}
        {perf.stutters && (!debug || bar) ? (
          <StutterRow
            label={`Jumps >${STUTTER_MS}/m`}
            summary={perf.stutters.video}
            hint={`Times the video hung for over ${STUTTER_MS} ms in the last ${windowLabel}, then the longest. A frame normally arrives every 33 to 50 ms.`}
          />
        ) : null}
        {perf.stutters && debug && !bar ? stutterDebugRows : null}
        {perf.quality ? <SmoothRow quality={perf.quality} /> : null}
        {perf.lag ? (
          <LagRow
            estimate={perf.lag.estimate}
            measurement={perf.lag.measurement}
          />
        ) : null}
        {debug && !bar ? soundcheck : null}
      </div>
      {bar && debug && (
        <div className='perf-hud-panel perf-hud-panel--debug'>
          {perf.quality ? <FramesRow frames={perf.quality.frames} /> : null}
          {perf.quality?.auto ? <AutoRows auto={perf.quality.auto} /> : null}
          {perf.stutters ? stutterDebugRows : null}
          {soundcheck}
        </div>
      )}
    </div>
  )
}
