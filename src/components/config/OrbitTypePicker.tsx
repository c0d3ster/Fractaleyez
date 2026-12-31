import React, { useCallback, useEffect, useRef } from 'react'

import { configDefaults } from '../../config/configDefaults'
import { getOrbitType, knobsAfterSwitch, ORBIT_KNOBS, ORBIT_TYPES, orbitTypesEnabled, type OrbitKnob, type OrbitParams, type OrbitType } from '../../visualization/orbit-types'
import { tourEvents } from '../../tour/tourEvents'
import { tourTarget } from '../../tour/tourTargets'
import { useAfterStartup } from '../../utils/afterStartup'
import { useOptionLock } from '../upgrade/OptionPreviewProvider'
import { useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { useInfo } from './info/info'
import './FractalTypePicker.css'
import './OrbitTypePicker.css'

const THUMB_W = 90
const THUMB_H = 60
const THUMB_POINTS = 1500

/** The knobs' default names, for telling which knobs two types share (a type that keeps a name keeps the knob's meaning). */
const DEFAULT_KNOB_NAMES = Object.fromEntries(ORBIT_KNOBS.map((knob) => [knob, configDefaults.orbit[knob].name])) as Record<OrbitKnob, string>

/**
 * A dot picture of one layer of the type at its own defaults, fitted inside the thumbnail. A centered type stays on the origin; the others
 * are centered on their bounds (Hopalong's mirror line runs through their middle, not through the origin). Both axes take one scale, so the
 * shape keeps its symmetry instead of being stretched to the thumbnail's width.
 */
const drawThumbnail = (canvas: HTMLCanvasElement, type: OrbitType): void => {
  const context = canvas.getContext('2d')
  if (!context) return
  const xs = new Float32Array(THUMB_POINTS)
  const ys = new Float32Array(THUMB_POINTS)
  // Only the particles the orbit draws (see OrbitType.drawn), so the thumbnail matches it.
  const drawn = type.drawn?.(type.defaults, THUMB_POINTS) ?? THUMB_POINTS
  let xMin = Infinity; let xMax = -Infinity; let yMin = Infinity; let yMax = -Infinity
  type.generate(type.defaults, 1, THUMB_POINTS, (_layer, index, x, y) => {
    if (index >= drawn) return
    xs[index] = x
    ys[index] = y
    xMin = Math.min(xMin, x)
    xMax = Math.max(xMax, x)
    yMin = Math.min(yMin, y)
    yMax = Math.max(yMax, y)
  })
  const centerX = type.centered ? 0 : (xMin + xMax) / 2
  const centerY = type.centered ? 0 : (yMin + yMax) / 2
  const reach = Math.max(xMax - centerX, centerX - xMin, yMax - centerY, centerY - yMin)
  const scale = reach > 0 ? (THUMB_H * 0.46) / reach : 1
  context.fillStyle = '#000'
  context.fillRect(0, 0, THUMB_W, THUMB_H)
  context.fillStyle = '#f0c860'
  // A few thousand hops from one seed fill Hopalong's lattice unevenly, so an off-center type is drawn with its mirror images across
  // both axes and both diagonals: the square symmetry its full orbit has.
  const mirrors = type.centered ? 1 : 8
  for (let i = 0; i < drawn; i++) {
    const u = (xs[i]! - centerX) * scale
    const v = (ys[i]! - centerY) * scale
    for (let m = 0; m < mirrors; m++) {
      const swap = m >= 4
      const x = (swap ? v : u) * (m % 2 === 1 ? -1 : 1)
      const y = (swap ? u : v) * (Math.floor(m / 2) % 2 === 1 ? -1 : 1)
      context.fillRect(THUMB_W / 2 + x, THUMB_H / 2 - y, 1, 1)
    }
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
  const { lockClass, mark, describe } = useOptionLock('orbitType')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Drawn once startup has settled, like the fractal Type thumbnails.
  const ready = useAfterStartup()

  useEffect(() => {
    if (ready && canvasRef.current) drawThumbnail(canvasRef.current, type)
  }, [ready, type])

  return (
    <button
      type='button'
      className={`fractal-type${selected ? ' fractal-type--active' : ''}${lockClass(index)}`}
      aria-pressed={selected}
      {...info(describe(index, `${type.label}. ${type.description}`))}
      onClick={() => onPick(index)}
    >
      <canvas ref={canvasRef} className='fractal-type__thumb' width={THUMB_W} height={THUMB_H} />
      <span className='fractal-type__label'>{type.label}</span>
      {mark(index)}
    </button>
  )
}

type OrbitTypePickerProps = {
  /** The expanded config window: the bigger spacing of the fractal Type row. */
  expanded?: boolean
  /** The mobile Orbit page: one row of small thumbnails above the knobs, scrolling sideways once the types outgrow it. */
  compact?: boolean
}

/** The orbit layer's Type: one button per orbit type, each with a dot picture of it, at the top of the orbit section like the fractal's. */
const OrbitTypePickerInner = ({ expanded = false, compact = false }: OrbitTypePickerProps): React.ReactElement => {
  const { updateConfigItem } = useConfigContext()
  const current = Math.round(useConfigSelector((config) => config.orbit.kind.value))
  // Switching types keeps the knobs that mean the same in both and sets the ones the new type reads differently to its defaults.
  const switchTo = useCallback((index: number): void => {
    const { orbit } = window.config
    if (index === Math.round(orbit.kind.value)) {
      // Keeping the one it has is a choice too, for the tour.
      tourEvents.emit({ type: 'pick', pick: 'orbitType' })
      return
    }
    const to = ORBIT_TYPES[index]
    if (!to) return
    const knobs = Object.fromEntries(ORBIT_KNOBS.map((knob) => [knob, orbit[knob].value])) as OrbitParams
    const next = knobsAfterSwitch(getOrbitType(orbit.kind.value), to, knobs, DEFAULT_KNOB_NAMES)
    updateConfigItem('orbit', 'kind', index)
    // The Type sets these, not the visitor.
    tourEvents.mute(() => ORBIT_KNOBS.forEach((knob) => {
      if (next[knob] !== knobs[knob]) updateConfigItem('orbit', knob, next[knob])
    }))
  }, [updateConfigItem])
  const { pick, pickerProps } = useOptionLock('orbitType')
  const handlePick = useCallback((index: number): void => pick({
    option: index,
    name: ORBIT_TYPES[index]?.label ?? 'This type',
    isOn: ({ orbit }) => Math.round(orbit.kind.value) === index,
    apply: () => switchTo(index),
  }), [pick, switchTo])
  return (
    <div className={`fractal-types${expanded ? ' fractal-types--expanded' : ''}${compact ? ' orbit-types--compact' : ''}`} {...pickerProps} {...tourTarget('types-orbit')}>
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
