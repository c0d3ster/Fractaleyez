import React, { useCallback, useEffect, useRef, useState } from 'react'
import './BeatHud.css'

import { DEFAULT_ENABLED_BANDS, estimateTempo, type RollLevel } from 'beatsense'
import { sourceNow, useHud } from './HudContext'
import { DEFAULT_VIEW_MS, MIN_VIEW_MS, WAVEFORM_HISTORY_MS, WAVEFORM_W, WaveformTrack, waveformLayout, type WaveformView } from './waveformTrack'
import { listenWheel, zoomView } from './wheelZoom'
import { trackCanvasResolution } from './canvasResolution'

// The tempo moves slowly, so it is re-read twice a second, and only drawn again when the number shown changes.
const TEMPO_UPDATE_INTERVAL_MS = 500
const MIRRORED_KEY = 'beatHudMirrored'
const ZOOM_RANGE = { minMs: MIN_VIEW_MS, maxMs: WAVEFORM_HISTORY_MS }
// A click waits this long before switching the view, so the two clicks of a double-click (which resets the zoom) do not switch it twice.
const CLICK_DELAY_MS = 250
// The BPM comes from the tempo tracker (steady, read from the onset bands), the consistency from the last 12 s of detected beats and the key
// from the key reader. The rhythm name comes held from the source (RhythmLabeler), so every HUD reading the same source shows the same one.
type TempoShown = { bpm: number | null; consistency: number | null; camelot: string | null; keyName: string | null; keyConfidence: number | null }
const NO_TEMPO: TempoShown = { bpm: null, consistency: null, camelot: null, keyName: null, keyConfidence: null }
const samePercent = (a: number | null, b: number | null): boolean => (a === null ? b === null : b !== null && Math.round(a * 100) === Math.round(b * 100))

const sameTempo = (a: TempoShown, b: TempoShown): boolean =>
  (a.bpm === null ? b.bpm === null : b.bpm !== null && Math.round(a.bpm) === Math.round(b.bpm)) &&
  samePercent(a.consistency, b.consistency) && a.camelot === b.camelot && samePercent(a.keyConfidence, b.keyConfidence)

// Storage can be blocked (a private window, cleared site data); the view then just starts mirrored.
const readMirrored = (): boolean => {
  try {
    return window.localStorage.getItem(MIRRORED_KEY) !== 'false'
  } catch {
    return true
  }
}

const saveMirrored = (mirrored: boolean): void => {
  try {
    window.localStorage.setItem(MIRRORED_KEY, String(mirrored))
  } catch {
    // Not saved; it still applies until the window closes.
  }
}

export type BeatHudProps = {
  /**
   * A row under the hit strip marking each drum the hit classifier calls (from the source's getDrumHits), each drum in a row of its own
   * from kick at the bottom to hat on top: kick a red circle, snare a yellow square, clap a pink triangle, hat a teal diamond, small
   * next to the waveform. It adds to the HUD's height; the waveform keeps its own. Off by default.
   */
  drumRow?: boolean
  /** The waveform's height in the HUD's units (its ruler and hit strip included): 120 by default, less for a tight column. */
  waveformHeight?: number
  /** The drum row's height in the HUD's units: 48 by default. A shorter row has smaller marks. */
  drumRowHeight?: number
  /**
   * Called with the length of time shown (ms, its right edge is now) once on mount and whenever the wheel or a double-click changes it,
   * so something drawn beside the HUD can show the same window.
   */
  onViewChange?: (viewMs: number) => void
  /**
   * Also show how sure each reading is, for checking the analysis: the beats' consistency after the BPM, and the key's name and the
   * model's confidence after its Camelot code. Off by default: the BPM and the Camelot code alone.
   */
  confidences?: boolean
}

export const BeatHud = ({ drumRow = false, waveformHeight, drumRowHeight, onViewChange, confidences = false }: BeatHudProps = {}): React.ReactElement => {
  const { source, ticker, hint } = useHud()
  // Taller with the drum row, which is added below the waveform rather than taken from it.
  const height = waveformLayout(drumRow, { waveformHeight, drumRowHeight }).height
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [tempo, setTempo] = useState<TempoShown>(NO_TEMPO)
  const [rhythm, setRhythm] = useState('')
  // The snare roll's note value (4, 8 or 16), read from the source each tick; React skips the render when it has not changed.
  const [roll, setRoll] = useState<RollLevel | null>(null)
  const mirroredRef = useRef(readMirrored())
  const viewMsRef = useRef(DEFAULT_VIEW_MS)
  const redrawRef = useRef<(() => void) | null>(null)
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The newest callback, read when the view changes, so a new function each render does not re-subscribe the drawing.
  const onViewChangeRef = useRef(onViewChange)
  onViewChangeRef.current = onViewChange

  useEffect(() => {
    onViewChangeRef.current?.(viewMsRef.current)
  }, [])

  // A click switches between the mirrored view and the one growing up from the bottom, and draws it right away.
  const handleClick = useCallback((): void => {
    if (clickTimerRef.current !== null) clearTimeout(clickTimerRef.current)
    clickTimerRef.current = setTimeout(() => {
      clickTimerRef.current = null
      mirroredRef.current = !mirroredRef.current
      saveMirrored(mirroredRef.current)
      redrawRef.current?.()
    }, CLICK_DELAY_MS)
  }, [])

  // A double-click puts the zoom back to the default, and cancels the click that came with it.
  const handleDoubleClick = useCallback((): void => {
    if (clickTimerRef.current !== null) clearTimeout(clickTimerRef.current)
    clickTimerRef.current = null
    viewMsRef.current = DEFAULT_VIEW_MS
    onViewChangeRef.current?.(DEFAULT_VIEW_MS)
    redrawRef.current?.()
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let lastTempoAt = 0
    const updateTempo = (): void => {
      const now = sourceNow(source)
      if (now - lastTempoAt < TEMPO_UPDATE_INTERVAL_MS) return
      lastTempoAt = now
      const estimate = estimateTempo(source.getBeatTimes?.() ?? [])
      const key = source.getKey?.() ?? null
      const next: TempoShown = { bpm: source.getTempo?.()?.bpm ?? null, consistency: estimate?.consistency ?? null, camelot: key?.camelot ?? null, keyName: key?.name ?? null, keyConfidence: key?.confidence ?? null }
      setTempo((previous) => (sameTempo(previous, next) ? previous : next))
      setRhythm(source.getRhythmLabel?.()?.text ?? '')
    }

    const track = new WaveformTrack({ drumRow, waveformHeight, drumRowHeight })
    const view: WaveformView = { now: 0, viewMs: DEFAULT_VIEW_MS, enabled: DEFAULT_ENABLED_BANDS, ignoreMs: 0, mirrored: mirroredRef.current }
    // Redraws right away when the canvas is resized, since a resize clears it.
    const resolution = trackCanvasResolution(canvas, WAVEFORM_W, track.height, () => redrawRef.current?.())
    const draw = (): void => {
      resolution.apply(ctx)
      updateTempo()
      setRoll(source.getSnareRoll?.() ?? null)
      const timeline = source.getBeatTimeline?.()
      if (timeline) track.ingest(timeline.samples)
      track.recordGrid(source.getBeatGrid?.() ?? null)
      if (drumRow) track.recordDrums(source.getDrumHits?.() ?? null)
      // The timeline is stamped on the source's clock, so "now" is read there too (a popped-out window has its own).
      view.now = sourceNow(source)
      view.enabled = source.getEnabledBands?.() ?? DEFAULT_ENABLED_BANDS
      view.ignoreMs = source.getIgnoreMs?.() ?? 0
      view.mirrored = mirroredRef.current
      view.viewMs = viewMsRef.current
      track.draw(ctx, view)
    }
    redrawRef.current = draw

    const stopWheel = listenWheel(canvas, (deltaY) => {
      viewMsRef.current = zoomView(viewMsRef.current, deltaY, ZOOM_RANGE)
      onViewChangeRef.current?.(viewMsRef.current)
      draw()
    })
    const unsubscribe = ticker(draw, canvas)
    return (): void => {
      stopWheel()
      resolution.stop()
      unsubscribe()
      if (clickTimerRef.current !== null) clearTimeout(clickTimerRef.current)
    }
  }, [source, ticker, drumRow, waveformHeight, drumRowHeight])

  return (
    <div className='beat-hud-wrapper'>
      <div className='beat-hud-title-row'>
        <span className='beat-hud-bpm' {...hint('Tempo from the last 12 seconds of the onset bands. It follows small drifts, changes only once a new tempo has clearly taken over, and holds through a breakdown.' + (confidences ? ' The percentage is how steady the detected beats are: the share of gaps between them that are one beat (or one step of the rhythm grid) long, give or take 15%.' : ''))}>
          {tempo.bpm !== null ? `${Math.round(tempo.bpm)} BPM` : '— BPM'}
          {confidences && tempo.consistency !== null ? ` · ${Math.round(tempo.consistency * 100)}%` : ''}
        </span>
        <span className='beat-hud-label'>Beat</span>
        <span className='beat-hud-key' {...hint('The key of the music as its Camelot code: songs with the same code, or one number or letter apart, mix well. Read from the notes of about the last 45 seconds, so it takes 8 seconds to appear and can be a step off.' + (confidences ? ' The percentage is how sure the key model is.' : ''))}>
          {tempo.camelot ?? '—'}
          {confidences && tempo.keyName !== null && tempo.keyConfidence !== null ? ` ${tempo.keyName} · ${Math.round(tempo.keyConfidence * 100)}%` : ''}
        </span>
      </div>
      <div className='beat-hud' {...hint('Each band over time, dimmed if it can\'t trigger a beat. Dashed: the level a hit must pass. Bottom marks: hits. Top ruler: beats, bars and phrases. Scroll to zoom, double-click to reset, click to mirror.' + (drumRow ? ' Bottom row: the drum classifier\'s calls, kick a red circle, snare a yellow square, clap a pink triangle, hat a teal diamond.' : ''))}>
        <canvas ref={canvasRef} width={WAVEFORM_W} height={height} className='beat-hud-canvas' onClick={handleClick} onDoubleClick={handleDoubleClick} />
      </div>
      <div className='beat-hud-bottom-row'>
        <span className='beat-hud-feel' {...hint('The rhythm the drums play: four on the floor, breakbeat or two-step. It only names one it is sure of, so it is often blank, as in a breakdown. A name shows after 2 seconds and clears after 3.')}>
          {rhythm}
        </span>
        <span className='beat-hud-roll' {...hint('The snare roll, read from the snare and clap hits: 1/4, 1/8 or 1/16. In a buildup, Auto steps the mirrors 2, 4, 6, 8 with it.')}>
          {typeof roll === 'number' ? `1/${roll}` : ''}
        </span>
      </div>
    </div>
  )
}
