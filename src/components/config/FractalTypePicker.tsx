import React, { useCallback, useEffect, useMemo, useRef } from 'react'

import { FRACTAL_FAMILIES, fractalTypesEnabled, type FractalFamily } from '../../visualization/fractal-families'
import { resolveColorState } from '../../config/colorState'
import { useAfterStartup } from '../../utils/afterStartup'
import { subscribeUiTick } from '../../utils/uiTicker'
import { useConfigContext } from './context/ConfigProvider'
import { useScrollFades } from '../mobile/useScrollFades'
import { useConfigSelector } from './context/useConfigSelector'
import { useInfo } from './info/info'
import { MAP_MAX_ITER, MIN_RECOLOR_HUE_STEP, MIN_RECOLOR_INTERVAL_MS, drawEscapeCounts } from './escapeMapColors'
import { mainWindow } from './Pad'
import './FractalTypePicker.css'

const THUMB_W = 90
const THUMB_H = 60
const THUMB_MAX_ITER = 60

/**
 * Escape counts for a small picture of the family: its Julia set at the middle of its tour (where the Tour slider starts), framed like
 * the widest Scale. Computed once per thumbnail; the colors are painted from them like the shape pad's map, so they follow the palette.
 */
const thumbnailCounts = (family: FractalFamily): Float32Array => {
  const counts = new Float32Array(THUMB_W * THUMB_H)
  const [cRe, cIm] = family.tour[Math.floor(family.tour.length / 2)] ?? [0, 0]
  const radius = family.wholeSetRadius
  const orbit: [number, number] = [0, 0]
  const { thumbnailPixel } = family
  for (let y = 0; y < THUMB_H; y++) {
    for (let x = 0; x < THUMB_W; x++) {
      if (thumbnailPixel) {
        counts[y * THUMB_W + x] = thumbnailPixel(((x / (THUMB_W - 1)) * 2 - 1) * (THUMB_W / THUMB_H), 1 - (y / (THUMB_H - 1)) * 2, 2 / (THUMB_H - 1), { re: cRe, im: cIm })
        continue
      }
      orbit[0] = family.wholeSetCenter.re + ((x / (THUMB_W - 1)) * 2 - 1) * radius * (THUMB_W / THUMB_H)
      orbit[1] = family.wholeSetCenter.im + (1 - (y / (THUMB_H - 1)) * 2) * radius
      let escapedAt = -1
      for (let n = 0; n < THUMB_MAX_ITER; n++) {
        family.step(orbit, cRe, cIm)
        if (family.escaped(orbit[0], orbit[1])) {
          escapedAt = Math.min(n, MAP_MAX_ITER)
          break
        }
      }
      counts[y * THUMB_W + x] = escapedAt
    }
  }
  return counts
}

type TypeButtonProps = {
  family: FractalFamily
  index: number
  selected: boolean
  /** Placed in its kind's row (the two-row picker), not in order. */
  inRow: boolean
  onPick: (index: number) => void
}

const TypeButton = ({ family, index, selected, inRow, onPick }: TypeButtonProps): React.ReactElement => {
  const info = useInfo()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // The picture waits until startup has settled (it is in a closed category then anyway); the button shows without it until then.
  const ready = useAfterStartup()
  const counts = useMemo(() => (ready ? thumbnailCounts(family) : null), [family, ready])

  // Repaint when the visualizer's hue moves a visible step or the Color config changes, rate limited like the shape pad.
  useEffect(() => {
    if (!counts) return undefined
    let drawnHue = Number.NaN
    let drawnKey = ''
    let lastAt = Number.NEGATIVE_INFINITY
    const tick = (now: number): void => {
      const canvas = canvasRef.current
      if (!canvas) return
      const hue = mainWindow().getJuliaShape?.()?.hue ?? 0
      const color = resolveColorState(mainWindow().config.color)
      const changed = color.key !== drawnKey || !(Math.abs(hue - drawnHue) < MIN_RECOLOR_HUE_STEP)
      if (!changed || now - lastAt < MIN_RECOLOR_INTERVAL_MS) return
      lastAt = now
      drawnHue = hue
      drawnKey = color.key
      drawEscapeCounts(canvas, counts, hue, color)
    }
    tick(performance.now())
    return subscribeUiTick(tick, canvasRef.current)
  }, [counts])

  return (
    <button
      type='button'
      className={`fractal-type${selected ? ' fractal-type--active' : ''}`}
      style={inRow ? { gridRow: family.pickerRow } : undefined}
      aria-pressed={selected}
      {...info(`${family.label} · ${family.mathName}, ${family.formula}. ${family.description}`)}
      onClick={() => onPick(index)}
    >
      <canvas ref={canvasRef} className='fractal-type__thumb' width={THUMB_W} height={THUMB_H} />
      <span className='fractal-type__label'>{family.label}</span>
    </button>
  )
}

type FractalTypePickerProps = {
  /** The expanded config window: three per row, so the pictures are big enough to read. */
  expanded?: boolean
  /** Every Type in order, four to a row with nothing to scroll (the mobile Type tab), instead of a scrolling row per kind. */
  grid?: boolean
}

/**
 * The fractal layer's Type: one button per family, each with a little picture of it, above the Shape pad. Hovering or picking one shows
 * what it is in the info strip (a tooltip in the sidebar, which has none): the friendly name, then the math name and the map for anyone
 * who knows it, then a plain description.
 */
const FractalTypePickerInner = ({ expanded = false, grid = false }: FractalTypePickerProps): React.ReactElement => {
  const { updateConfigItem } = useConfigContext()
  const current = Math.round(useConfigSelector((config) => config.fractal.family.value))
  const handlePick = useCallback((index: number): void => updateConfigItem('fractal', 'family', index), [updateConfigItem])
  // Two rows of three show at a time; more Types scroll in from the side, with a fade on the edge that has more past it.
  const rowRef = useRef<HTMLDivElement>(null)
  const fades = useScrollFades(rowRef)
  useEffect(() => {
    const row = rowRef.current
    if (!row) return undefined
    // A mouse wheel scrolls up and down, which this row can't, so it scrolls the row sideways while there is more to see.
    const onWheel = (event: WheelEvent): void => {
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || row.scrollWidth <= row.clientWidth) return
      const before = row.scrollLeft
      row.scrollLeft += event.deltaY
      if (row.scrollLeft !== before) event.preventDefault()
    }
    row.addEventListener('wheel', onWheel, { passive: false })
    return () => row.removeEventListener('wheel', onWheel)
  }, [])
  // The picked Type is kept in view, as when a preset picks one past the edge.
  useEffect(() => {
    const row = rowRef.current
    const button = row?.children[current]
    if (!row || !(button instanceof HTMLElement)) return
    const left = button.offsetLeft - row.offsetLeft
    if (left < row.scrollLeft || left + button.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = left
  }, [current])
  return (
    <div className={`fractal-types${expanded ? ' fractal-types--expanded' : ''}`}>
      <div
        ref={rowRef}
        className={`fractal-types__row ${grid ? 'fractal-types__row--grid' : 'fractal-types__row--rows'}`}
        role='group'
        aria-label='Fractal type'
        data-fade-left={fades.left ? 'on' : 'off'}
        data-fade-right={fades.right ? 'on' : 'off'}
      >
        {FRACTAL_FAMILIES.map((each, index) => (
          <TypeButton key={each.key} family={each} index={index} selected={index === current} inRow={!grid} onPick={handlePick} />
        ))}
      </div>
    </div>
  )
}

/** The Type picker, shown only once the Types are released (the `fractalTypes` feature flag). */
export const FractalTypePicker = (props: FractalTypePickerProps): React.ReactElement | null =>
  fractalTypesEnabled() ? <FractalTypePickerInner {...props} /> : null
