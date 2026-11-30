import React, { useCallback, useEffect, useRef } from 'react'

import { configDefaults } from '../../config/configDefaults'
import { ORBIT_TYPES, orbitTypesEnabled, type OrbitParams, type OrbitType } from '../../visualization/orbit-types'
import { useAfterStartup } from '../../utils/afterStartup'
import { useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { useInfo } from './info/info'
import './FractalTypePicker.css'

const THUMB_W = 90
const THUMB_H = 60
const THUMB_POINTS = 1500

const DEFAULT_PARAMS: OrbitParams = {
  a: configDefaults.orbit.a.defaultValue as number,
  b: configDefaults.orbit.b.defaultValue as number,
  c: configDefaults.orbit.c.defaultValue as number,
  d: configDefaults.orbit.d.defaultValue as number,
  e: configDefaults.orbit.e.defaultValue as number,
}

/** A dot picture of one layer of the type at the default knobs, fitted to the thumbnail like the visualizer fits the orbit. */
const drawThumbnail = (canvas: HTMLCanvasElement, type: OrbitType): void => {
  const context = canvas.getContext('2d')
  if (!context) return
  const xs = new Float32Array(THUMB_POINTS)
  const ys = new Float32Array(THUMB_POINTS)
  type.generate(DEFAULT_PARAMS, 1, THUMB_POINTS, (_layer, index, x, y) => {
    xs[index] = x
    ys[index] = y
  })
  let reach = 0
  for (let i = 0; i < THUMB_POINTS; i++) reach = Math.max(reach, Math.abs(xs[i]!), Math.abs(ys[i]!))
  const scale = reach > 0 ? (THUMB_H * 0.46) / reach : 1
  context.fillStyle = '#000'
  context.fillRect(0, 0, THUMB_W, THUMB_H)
  context.fillStyle = '#f0c860'
  for (let i = 0; i < THUMB_POINTS; i++) {
    context.fillRect(THUMB_W / 2 + xs[i]! * scale, THUMB_H / 2 - ys[i]! * scale, 1, 1)
  }
}

type TypeButtonProps = {
  type: OrbitType
  index: number
  selected: boolean
  onPick: (index: number) => void
}

const TypeButton = ({ type, index, selected, onPick }: TypeButtonProps): React.ReactElement => {
  const info = useInfo()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Drawn once startup has settled, like the fractal Type thumbnails.
  const ready = useAfterStartup()

  useEffect(() => {
    if (ready && canvasRef.current) drawThumbnail(canvasRef.current, type)
  }, [ready, type])

  return (
    <button
      type='button'
      className={`fractal-type${selected ? ' fractal-type--active' : ''}`}
      aria-pressed={selected}
      {...info(`${type.label}. ${type.description}`)}
      onClick={() => onPick(index)}
    >
      <canvas ref={canvasRef} className='fractal-type__thumb' width={THUMB_W} height={THUMB_H} />
      <span className='fractal-type__label'>{type.label}</span>
    </button>
  )
}

type OrbitTypePickerProps = {
  /** The expanded config window or the mobile sheet: the bigger spacing of the fractal Type row. */
  expanded?: boolean
}

/** The orbit layer's Type: one button per orbit type, each with a dot picture of it, above the shape knobs. */
const OrbitTypePickerInner = ({ expanded = false }: OrbitTypePickerProps): React.ReactElement => {
  const { updateConfigItem } = useConfigContext()
  const current = Math.round(useConfigSelector((config) => config.orbit.kind.value))
  const handlePick = useCallback((index: number): void => updateConfigItem('orbit', 'kind', index), [updateConfigItem])
  return (
    <div className={`fractal-types${expanded ? ' fractal-types--expanded' : ''}`}>
      <div className='fractal-types__row' role='group' aria-label='Orbit type'>
        {ORBIT_TYPES.map((each, index) => (
          <TypeButton key={each.key} type={each} index={index} selected={index === current} onPick={handlePick} />
        ))}
      </div>
    </div>
  )
}

/** The orbit Type picker, shown only once the orbit types are released (the `orbitTypes` feature flag). */
export const OrbitTypePicker = (props: OrbitTypePickerProps): React.ReactElement | null =>
  orbitTypesEnabled() ? <OrbitTypePickerInner {...props} /> : null
