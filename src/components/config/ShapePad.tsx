import React, { useCallback, useEffect, useRef, useState } from 'react'
import { getFractalFamily, type FractalFamily } from '../../visualization/fractal-families'
import { pathToSlider } from '../../visualization/tour-path'
import './ShapePad.css'
import '../upgrade/premiumOutline.css'
import { mainWindow, Pad, PadPoint } from './Pad'
import { tourEvents } from '../../tour/tourEvents'
import { tourTarget } from '../../tour/tourTargets'
import { useAfterStartup } from '../../utils/afterStartup'
import { subscribeUiTick } from '../../utils/uiTicker'
import { colorConfig } from '../../config/color.config'
import { resolveColorState } from '../../config/colorState'
import { MANUAL_SHAPE } from '../../config/freeOptions.config'
import { MIN_RECOLOR_HUE_STEP, MIN_RECOLOR_INTERVAL_MS, drawEscapeCounts } from './escapeMapColors'
import { useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { useOptionLock } from '../upgrade/OptionPreviewProvider'
import { useUpgrade } from '../upgrade/UpgradeProvider'
import { prewarmEscapeMaps, requestEscapeMap } from './escapeMapCache'

// The pad fills its column (3:2, see ShapePad.css); the canvases use a fixed backing size that
// stays sharp when scaled to the column width.
const PAD_W = 480
const PAD_H = 320
const BACKING = 1
// The map is only a coarse color picture, so it is drawn at a quarter of the overlay's pixels and CSS scales it up.
const MAP_BACKING = 0.5

type ShapeReadout = { re: number; im: number; manual: boolean; hue: number; saturation: number; targetRe: number; targetIm: number; homeRe: number; homeIm: number }

const toPixel = ({ mapView }: FractalFamily, re: number, im: number, width: number, height: number): [number, number] => [
  ((re - mapView.reMin) / (mapView.reMax - mapView.reMin)) * width,
  ((mapView.imMax - im) / (mapView.imMax - mapView.imMin)) * height,
]

const drawOverlay = (canvas: HTMLCanvasElement, family: FractalFamily, shape: ShapeReadout): void => {
  const context = canvas.getContext('2d')
  if (!context) return
  const { width, height } = canvas
  context.clearRect(0, 0, width, height)

  context.save()
  context.setLineDash([5, 4])
  context.lineWidth = 1.5
  context.strokeStyle = 'rgba(255,255,255,0.65)'
  context.beginPath()
  family.tour.forEach(([re, im], index) => {
    const [x, y] = toPixel(family, re, im, width, height)
    if (index === 0) context.moveTo(x, y)
    else context.lineTo(x, y)
  })
  context.stroke()
  context.restore()

  context.fillStyle = '#46e6c8'
  family.famousShapes.forEach(({ re, im }) => {
    const [x, y] = toPixel(family, re, im, width, height)
    context.beginPath()
    context.arc(x, y, 3, 0, Math.PI * 2)
    context.fill()
  })

  // The shape trails its destination at a Speed-based rate (the pointer's spot in manual mode, the Morph
  // slider's spot plus any Switcheroo hop on the tour), so mark where it is headed.
  if (Math.hypot(shape.targetRe - shape.re, shape.targetIm - shape.im) > 0.01) {
    const [targetX, targetY] = toPixel(family, shape.targetRe, shape.targetIm, width, height)
    context.lineWidth = 1.5
    context.fillStyle = '#ff5db1'
    context.strokeStyle = 'rgba(0,0,0,0.6)'
    context.beginPath()
    context.arc(targetX, targetY, 6.5, 0, Math.PI * 2)
    context.fill()
    context.stroke()
  }

  // The crosshair is the value a preset stores (the Morph slider's spot, or the point picked in manual mode). While the shape is
  // somewhere else, for instance during a Switcheroo hop or the glide back after one, a faded crosshair marks where it is right now,
  // as the Morph slider shows it with a faded thumb.
  const color = shape.manual ? '#ff5db1' : '#ffffff'
  const [homeX, homeY] = toPixel(family, shape.homeRe, shape.homeIm, width, height)
  const [nowX, nowY] = toPixel(family, shape.re, shape.im, width, height)
  if (Math.hypot(homeX - nowX, homeY - nowY) > CURRENT_MIN_PIXELS) {
    context.save()
    context.globalAlpha = CURRENT_ALPHA
    drawCrosshair(context, nowX, nowY, color)
    context.restore()
  }
  drawCrosshair(context, homeX, homeY, color)
}

// Within this many pixels of the crosshair the faded one would only blur it, so it is left out.
const CURRENT_MIN_PIXELS = 3
const CURRENT_ALPHA = 0.4

const drawCrosshair = (context: CanvasRenderingContext2D, x: number, y: number, color: string): void => {
  context.lineWidth = 2
  context.strokeStyle = color
  context.beginPath()
  context.arc(x, y, 8, 0, Math.PI * 2)
  context.stroke()
  context.beginPath()
  context.moveTo(x - 14, y)
  context.lineTo(x - 4, y)
  context.moveTo(x + 4, y)
  context.lineTo(x + 14, y)
  context.moveTo(x, y - 14)
  context.lineTo(x, y - 4)
  context.moveTo(x, y + 4)
  context.lineTo(x, y + 14)
  context.stroke()
  context.fillStyle = color
  context.beginPath()
  context.arc(x, y, 2, 0, Math.PI * 2)
  context.fill()
}

const MANUAL_UPGRADE_REASON = 'Picking your own fractal shape is a premium feature. Lucid and Third Eye include it. Morph stays free.'

const HINT = 'Drag to pick a shape. The ring is the shape now, the pink dot where it is heading, and the dashed line the path Morph takes. Double-click to go back to Morph.'
const LOCKED_HINT = 'The shape follows the path Morph takes (the dashed line), and the named shapes jump to their stop on it. Picking your own (Manual) comes with Lucid and Third Eye.'

type ShapeModeSwitchProps = {
  manual: boolean
  manualLocked: boolean
  /** The third eye while a tour has Manual open. */
  manualMark: React.ReactElement | null
  onTour: () => void
  onManual: () => void
}

/** Morph | Manual under the pad's title. Manual shows the premium outline when the plan doesn't include it, or the third eye while a tour has it open. */
const ShapeModeSwitch = ({ manual, manualLocked, manualMark, onTour, onManual }: ShapeModeSwitchProps): React.ReactElement => (
  <span className='shape-mode-switch' role='group' aria-label='Shape mode'>
    <button type='button' className={`shape-mode-option${manual ? '' : ' shape-mode-option--active'}`} aria-pressed={!manual} onClick={onTour}>
      Morph
    </button>
    <button
      type='button'
      className={`shape-mode-option${manual ? ' shape-mode-option--active' : ''}${manualLocked ? ' shape-mode-option--premium premium-outline' : ''}`}
      aria-pressed={manual}
      onClick={onManual}
    >
      {manualMark}
      {manualLocked ? '✦ ' : ''}Manual
    </button>
  </span>
)

const formatCoordinate = (value: number): string => `${value < 0 ? '−' : ''}${Math.abs(value).toFixed(3)}`

type ShapePadProps = {
  /**
   * The mobile Fractal page (docs/mobile-design/FractalShape.html): a small pad without a title or readouts, with the Morph | Manual
   * switch and the named shapes in a column beside it.
   */
  compact?: boolean
}

export const ShapePad = ({ compact = false }: ShapePadProps): React.ReactElement => {
  const mandelbrotRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const lastDrawnKey = useRef('')
  const iterationsRef = useRef<Float32Array | null>(null)
  const drawnHueRef = useRef(Number.NaN)
  const drawnColorKeyRef = useRef('')
  const lastRecolorAtRef = useRef(0)
  // Picking your own shape (drag, Manual) is premium; Morph, its named shapes and going back to it are open to all.
  const { isLocked, mark } = useOptionLock('fractalShape')
  const manualLocked = isLocked(MANUAL_SHAPE)
  const { updateConfigItem } = useConfigContext()
  const family = getFractalFamily(useConfigSelector((config) => config.fractal.family.value))
  const familyRef = useRef(family)
  familyRef.current = family
  const { requestUpgrade } = useUpgrade()
  const [readout, setReadout] = useState<ShapeReadout>({ re: -0.75, im: 0, manual: false, hue: 0, saturation: colorConfig.saturation_DEFAULT, targetRe: -0.75, targetIm: 0, homeRe: -0.75, homeIm: 0 })

  // The map is the family's own parameter plane, so a new Type redraws it and the overlay. The first one waits until startup has settled.
  const ready = useAfterStartup()
  useEffect(() => {
    const canvas = mandelbrotRef.current
    if (!canvas || !ready) return
    lastDrawnKey.current = ''
    prewarmEscapeMaps(canvas.width, canvas.height)
    // Until this Type's map is ready the old one would be the wrong picture, so the map is blank for that moment.
    iterationsRef.current = null
    canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
    return requestEscapeMap(family, canvas.width, canvas.height, (values) => {
      iterationsRef.current = values
      drawnHueRef.current = 0
      const color = resolveColorState(mainWindow().config.color)
      drawnColorKeyRef.current = color.key
      drawEscapeCounts(canvas, values, 0, color)
    })
  }, [family, ready])

  // Poll the visualizer's current shape on the shared UI tick so the dot follows the Morph slider, glides, and
  // Switcheroo hops, the same way the camera pad stays in sync with the real mouse.
  useEffect(() => {
    const tick = (now: number): void => {
      const overlay = overlayRef.current
      const shape = mainWindow().getJuliaShape?.()
      const map = mandelbrotRef.current
      const iterations = iterationsRef.current
      // Recolor the map when the visualizer's hue moves (slow drift plus the beat color shift) by a visible
      // step, or when anything in the Color config changes.
      const color = resolveColorState(mainWindow().config.color)
      const colorChanged = shape
        && (Math.abs(shape.hue - drawnHueRef.current) >= MIN_RECOLOR_HUE_STEP || color.key !== drawnColorKeyRef.current)
      if (shape && colorChanged && map && iterations && now - lastRecolorAtRef.current >= MIN_RECOLOR_INTERVAL_MS) {
        lastRecolorAtRef.current = now
        drawnHueRef.current = shape.hue
        drawnColorKeyRef.current = color.key
        drawEscapeCounts(map, iterations, shape.hue, color)
      }
      if (overlay && shape) {
        const key = `${familyRef.current.key},${shape.re.toFixed(4)},${shape.im.toFixed(4)},${shape.manual},${shape.targetRe.toFixed(3)},${shape.targetIm.toFixed(3)},${shape.homeRe.toFixed(3)},${shape.homeIm.toFixed(3)}`
        if (key !== lastDrawnKey.current) {
          lastDrawnKey.current = key
          drawOverlay(overlay, familyRef.current, shape)
          setReadout(shape)
        }
      }
    }
    // Drawn at once, so the path is there with the pad and not a tick later.
    tick(performance.now())
    return subscribeUiTick(tick, overlayRef.current)
  }, [])

  const handlePick = useCallback((point: PadPoint, phase: 'start' | 'move'): void => {
    if (manualLocked) {
      if (phase === 'start') requestUpgrade(MANUAL_UPGRADE_REASON, 'premium option')
      return
    }
    // Not a config item, so ConfigProvider doesn't see it.
    if (phase === 'start') tourEvents.emit({ type: 'pick', pick: 'glide' })
    const { mapView } = family
    mainWindow().setJuliaShape?.(
      mapView.reMin + point.x * (mapView.reMax - mapView.reMin),
      mapView.imMax - point.y * (mapView.imMax - mapView.imMin),
    )
  }, [family, manualLocked, requestUpgrade])

  const handleReset = useCallback((): void => {
    mainWindow().clearJuliaShape?.()
  }, [])

  // Manual from Morph holds the shape that is showing; the pad, a chip or a drag then moves it.
  const handleManual = useCallback((): void => {
    if (manualLocked) {
      requestUpgrade(MANUAL_UPGRADE_REASON, 'premium option')
      return
    }
    const shape = mainWindow().getJuliaShape?.()
    if (shape && !shape.manual) mainWindow().setJuliaShape?.(shape.re, shape.im)
  }, [manualLocked, requestUpgrade])

  // A named shape is a stop on Morph's path, so picking one moves the Morph slider there and the shape stays on the path, where
  // Switcheroo keeps hopping along the path. Free for everyone; from Manual it hands the shape back to Morph first.
  const pickNamedShape = useCallback((tourStop: number): void => {
    const { min, max } = mainWindow().config.fractal.tour
    mainWindow().clearJuliaShape?.()
    tourEvents.mute(() => updateConfigItem('fractal', 'tour', min + pathToSlider(family, tourStop) * (max - min)))
    tourEvents.emit({ type: 'pick', pick: 'shape' })
  }, [family, updateConfigItem])

  const modeSwitch = <ShapeModeSwitch manual={readout.manual} manualLocked={manualLocked} manualMark={mark(MANUAL_SHAPE)} onTour={handleReset} onManual={handleManual} />
  const chips = (
    <div className='shape-pad-chips' {...tourTarget('shapes')}>
      {family.famousShapes.map(({ name, tourStop }) => (
        <button
          key={name}
          type='button'
          className='shape-pad-chip'
          onClick={() => pickNamedShape(tourStop)}
        >
          {name}
        </button>
      ))}
    </div>
  )
  const canvases = (
    <>
      <canvas
        ref={mandelbrotRef}
        className='shape-pad-canvas'
        width={PAD_W * MAP_BACKING}
        height={PAD_H * MAP_BACKING}
      />
      <canvas
        ref={overlayRef}
        className='shape-pad-canvas shape-pad-canvas--overlay'
        width={PAD_W * BACKING}
        height={PAD_H * BACKING}
      />
    </>
  )
  const hint = [manualLocked ? LOCKED_HINT : HINT, family.mapHint].filter(Boolean).join(' ')

  if (compact) {
    return (
      <div className='shape-pad-compact'>
        <div className='shape-pad-compact__pad'>
          <Pad label={null} onPick={handlePick} onReset={handleReset} hint={hint}>{canvases}</Pad>
        </div>
        <div className='shape-pad-compact__side'>
          {modeSwitch}
          {chips}
        </div>
      </div>
    )
  }

  return (
    <Pad
      label={(
        <>
          Shape
          {modeSwitch}
        </>
      )}
      onPick={handlePick}
      onReset={handleReset}
      readouts={[`Re ${formatCoordinate(readout.re)}`, `Im ${formatCoordinate(readout.im)}`]}
      hint={hint}
      footer={chips}
    >
      {canvases}
    </Pad>
  )
}
