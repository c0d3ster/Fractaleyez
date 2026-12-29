import React, { useCallback, useEffect, useMemo, useRef } from 'react'

import { FRACTAL_FAMILIES, fractalTypesEnabled, type FractalFamily } from '../../visualization/fractal-families'
import { resolveColorState } from '../../config/colorState'
import { tourTarget } from '../../tour/tourTargets'
import { useAfterStartup } from '../../utils/afterStartup'
import { subscribeUiTick } from '../../utils/uiTicker'
import { useOptionLock } from '../upgrade/OptionPreviewProvider'
import { useConfigContext } from './context/ConfigProvider'
import { useScrollFades } from '../mobile/useScrollFades'
import { useConfigSelector } from './context/useConfigSelector'
import { useInfo } from './info/info'
import { MIN_RECOLOR_HUE_STEP, MIN_RECOLOR_INTERVAL_MS, drawEscapeCounts } from './escapeMapColors'
import { thumbnailCounts } from './fractalThumbnail'
import { typeSlots, type TypeSlot } from './fractalTypeSlots'
import { mainWindow } from './Pad'
import './FractalTypePicker.css'

const THUMB_W = 90
const THUMB_H = 60

type TypeButtonProps = {
  family: FractalFamily
  index: number
  selected: boolean
  /** Its slot in the two-row picker; without one it is placed in order (the mobile grid). */
  slot?: TypeSlot
  onPick: (index: number) => void
}

const TypeButton = ({ family, index, selected, slot, onPick }: TypeButtonProps): React.ReactElement => {
  const info = useInfo()
  const { lockClass, mark, describe } = useOptionLock('fractalType')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // The picture waits until startup has settled (it is in a closed category then anyway); the button shows without it until then.
  const ready = useAfterStartup()
  const counts = useMemo(() => (ready ? thumbnailCounts(family, THUMB_W, THUMB_H) : null), [family, ready])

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
      className={`fractal-type${selected ? ' fractal-type--active' : ''}${lockClass(index)}`}
      style={slot ? { gridRow: slot.row, gridColumn: slot.column } : undefined}
      aria-pressed={selected}
      {...info(describe(index, `${family.label} · ${family.mathName}, ${family.formula}. ${family.description}`))}
      onClick={() => onPick(index)}
    >
      <canvas ref={canvasRef} className='fractal-type__thumb' width={THUMB_W} height={THUMB_H} />
      <span className='fractal-type__label'>{family.label}</span>
      {mark(index)}
    </button>
  )
}

// Fixed for the session: the Types never change while the app runs.
const SLOTS = typeSlots(FRACTAL_FAMILIES)

type FractalTypePickerProps = {
  /** The expanded config window: three per row, so the pictures are big enough to read. */
  expanded?: boolean
  /** Every Type in order, four to a row with nothing to scroll (the mobile Type tab), instead of two rows that scroll sideways. */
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
  const { pick, pickerProps } = useOptionLock('fractalType')
  const handlePick = useCallback((index: number): void => pick({
    option: index,
    name: FRACTAL_FAMILIES[index]?.label ?? 'This type',
    isOn: ({ fractal }) => Math.round(fractal.family.value) === index,
    apply: () => updateConfigItem('fractal', 'family', index),
  }), [pick, updateConfigItem])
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
    <div className={`fractal-types${expanded ? ' fractal-types--expanded' : ''}`} {...pickerProps} {...tourTarget('types-fractal')}>
      <div
        ref={rowRef}
        className={`fractal-types__row ${grid ? 'fractal-types__row--grid' : 'fractal-types__row--rows'}`}
        role='group'
        aria-label='Fractal type'
        data-fade-left={fades.left ? 'on' : 'off'}
        data-fade-right={fades.right ? 'on' : 'off'}
      >
        {FRACTAL_FAMILIES.map((each, index) => (
          <TypeButton key={each.key} family={each} index={index} selected={index === current} slot={grid ? undefined : SLOTS[index]} onPick={handlePick} />
        ))}
      </div>
    </div>
  )
}

/** The Type picker, shown only once the Types are released (the `fractalTypes` feature flag). */
export const FractalTypePicker = (props: FractalTypePickerProps): React.ReactElement | null =>
  fractalTypesEnabled() ? <FractalTypePickerInner {...props} /> : null
