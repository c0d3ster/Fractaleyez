import React, { useCallback, useEffect, useRef, useState } from 'react'

import { logoConfig } from '../../config/logo.config'
import type { AppConfig, LogoType } from '../../config/configDefaults'
import { getResolvedSpriteUrl } from '../../utils/spriteCache'
import { tourTarget } from '../../tour/tourTargets'
import { useAfterStartup } from '../../utils/afterStartup'
import {
  BLOOM_STRIDE,
  ROUND_EDGE,
  bloomGenerations,
  bloomKnobs,
  getBloomShape,
  layoutBloom,
  type BloomKnobs,
  type Edge,
} from '../../visualization/layers/logo-bloom'
import { edgeFromHull, traceHull } from '../../visualization/layers/logo-hull'
import { useOptionLock } from '../upgrade/OptionPreviewProvider'
import { useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { useInfo } from './info/info'
import './FractalTypePicker.css'
import './LogoTypePicker.css'

const THUMB_W = 90
const THUMB_H = 60
// Two rows of three; past that the picker pages.
export const LOGO_TYPES_PER_PAGE = 6
// The most copies a thumbnail draws, and how big its logo is when the bloom's generations are counted.
const THUMB_CAP = 400
const THUMB_ROOT_PX = 40
// Zoom's thumbnail: a moment of the dive, framed on the second copy so the logo spills past the tile with the next ones nested inside.
const ZOOM_THUMB_SIZES = [1, 0.32, 0.1, 0.032]
const ZOOM_THUMB_FRAME = 0.32

// How long the knobs must rest before the thumbnails redraw with them, so dragging a slider does not redraw six canvases every frame.
const KNOB_REDRAW_MS = 150

/** A Type's name, as its button shows it. */
export const logoTypeName = ({ logo: { type: { options, labels } } }: AppConfig, type: LogoType): string => labels[options.indexOf(type)] ?? type

/** The pages of the picker, in Type order. */
export const logoTypePages = (types: readonly LogoType[]): LogoType[][] =>
  Array.from({ length: Math.ceil(types.length / LOGO_TYPES_PER_PAGE) }, (_, page) =>
    types.slice(page * LOGO_TYPES_PER_PAGE, (page + 1) * LOGO_TYPES_PER_PAGE))

/** The page a Type is on. */
export const pageOfLogoType = (types: readonly LogoType[], type: LogoType): number =>
  Math.max(0, Math.floor(types.indexOf(type) / LOGO_TYPES_PER_PAGE))

type Copy = { x: number; y: number; size: number; angle: number }

/** What a Type's thumbnail draws, in the logo's units: the logo alone, Zoom's nested copies, or the shape's whole bloom with the knobs as set. */
const thumbnailCopies = (type: LogoType, edge: Edge, knobs: BloomKnobs): Copy[] => {
  if (type === 'single') return [{ x: 0, y: 0, size: 1, angle: 0 }]
  if (type === 'zoom') return ZOOM_THUMB_SIZES.map((size) => ({ x: 0, y: 0, size, angle: 0 }))
  const shape = getBloomShape(type)
  if (!shape) return []
  const generations = bloomGenerations(shape, knobs, edge, THUMB_ROOT_PX, THUMB_CAP)
  const out = new Float32Array(THUMB_CAP * BLOOM_STRIDE)
  const count = layoutBloom(shape, knobs, edge, generations, generations, THUMB_ROOT_PX, out)
  return Array.from({ length: count }, (_, i) => {
    const o = i * BLOOM_STRIDE
    return { x: out[o]!, y: out[o + 1]!, size: out[o + 2]!, angle: out[o + 3]! }
  })
}

/** Draws the copies fitted into the thumbnail (only those no bigger than `frameSize`, so a bigger one can spill past it), smallest first. */
const drawThumbnail = (canvas: HTMLCanvasElement, image: HTMLImageElement, copies: Copy[], frameSize = Infinity): void => {
  const context = canvas.getContext('2d')
  if (!context) return
  context.clearRect(0, 0, canvas.width, canvas.height)
  if (copies.length === 0) return
  const aspect = image.naturalWidth / image.naturalHeight
  const reach = (size: number): number => size * 0.5 * Math.max(1, aspect)
  const framed = copies.filter((c) => c.size <= frameSize)
  const x0 = Math.min(...framed.map((c) => c.x - reach(c.size)))
  const x1 = Math.max(...framed.map((c) => c.x + reach(c.size)))
  const y0 = Math.min(...framed.map((c) => c.y - reach(c.size)))
  const y1 = Math.max(...framed.map((c) => c.y + reach(c.size)))
  const unit = Math.min((canvas.width * 0.92) / (x1 - x0), (canvas.height * 0.92) / (y1 - y0))
  copies.forEach(({ x, y, size, angle }) => {
    const height = size * unit
    if (height < 0.75) return
    context.save()
    context.translate(canvas.width / 2 + (x - (x0 + x1) / 2) * unit, canvas.height / 2 - (y - (y0 + y1) / 2) * unit)
    context.rotate(angle)
    context.drawImage(image, (-height * aspect) / 2, -height / 2, height * aspect, height)
    context.restore()
  })
}

/** The logo image for the thumbnails, and its outline for the edge shapes (round until it is traced, or when the image cannot be read). */
const useLogoImage = (sprite: string | undefined): { image: HTMLImageElement | null; edge: Edge } => {
  const [state, setState] = useState<{ image: HTMLImageElement | null; edge: Edge }>({ image: null, edge: ROUND_EDGE })
  useEffect(() => {
    if (!sprite) return undefined
    let live = true
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = (): void => {
      if (!live) return
      let edge = ROUND_EDGE
      try {
        const scale = Math.min(1, 128 / Math.max(image.naturalWidth, image.naturalHeight))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
        const context = canvas.getContext('2d', { willReadFrequently: true })
        context?.drawImage(image, 0, 0, canvas.width, canvas.height)
        const pixels = context?.getImageData(0, 0, canvas.width, canvas.height)
        if (pixels) edge = edgeFromHull(traceHull(pixels.data, pixels.width, pixels.height, 128))
      } catch {
        // A cross-origin image can be drawn but not read: the edge shapes' thumbnails use a round outline.
      }
      setState({ image, edge })
    }
    image.src = getResolvedSpriteUrl(sprite)
    return () => { live = false }
  }, [sprite])
  return state
}

type TypeButtonProps = {
  type: LogoType
  label: string
  description: string
  selected: boolean
  image: HTMLImageElement | null
  edge: Edge
  knobs: BloomKnobs
  onPick: (type: LogoType) => void
}

const TypeButton = ({ type, label, description, selected, image, edge, knobs, onPick }: TypeButtonProps): React.ReactElement => {
  const info = useInfo()
  const { lockClass, mark, describe } = useOptionLock('logoType')
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const ready = useAfterStartup()
  useEffect(() => {
    if (!ready || !image || !canvasRef.current) return
    drawThumbnail(canvasRef.current, image, thumbnailCopies(type, edge, knobs), type === 'zoom' ? ZOOM_THUMB_FRAME : Infinity)
  }, [ready, image, edge, type, knobs])
  return (
    <button
      type='button'
      className={`fractal-type logo-type${selected ? ' fractal-type--active' : ''}${lockClass(type)}`}
      aria-pressed={selected}
      {...info(describe(type, `${label}. ${description}`))}
      onClick={() => onPick(type)}
    >
      <canvas ref={canvasRef} className='fractal-type__thumb logo-type__thumb' width={THUMB_W} height={THUMB_H} />
      <span className='fractal-type__label'>{label}</span>
      {mark(type)}
    </button>
  )
}

type LogoTypePickerProps = {
  /** The phone's logo page: all six in one short row, so the tab under it shows without scrolling. */
  compact?: boolean
}

/** The four Bloom knobs as set, settled: they update KNOB_REDRAW_MS after the last change. */
const useSettledKnobs = (): BloomKnobs => {
  const copies = useConfigSelector((config) => config.logo.bloomCopies.value)
  const shrink = useConfigSelector((config) => config.logo.bloomShrink.value)
  const reach = useConfigSelector((config) => config.logo.bloomReach.value)
  const twist = useConfigSelector((config) => config.logo.bloomTwist.value)
  const [knobs, setKnobs] = useState<BloomKnobs>(() => bloomKnobs(copies, shrink, reach, twist))
  useEffect(() => {
    const timer = window.setTimeout(() => setKnobs(bloomKnobs(copies, shrink, reach, twist)), KNOB_REDRAW_MS)
    return () => window.clearTimeout(timer)
  }, [copies, shrink, reach, twist])
  return knobs
}

/**
 * The logo's Type: Single, Zoom and the Bloom shapes, each with a little picture of it drawn from the logo on screen with the knobs as set,
 * two rows of three with arrows to the next page. The knobs stay as they are when the shape changes.
 */
export const LogoTypePicker = ({ compact = false }: LogoTypePickerProps): React.ReactElement => {
  const { updateConfigItem } = useConfigContext()
  const current = useConfigSelector((config) => config.logo.type.value)
  const typeItem = useConfigSelector((config) => config.logo.type)
  const sprite = useConfigSelector((config) => config.logo.sprite.value[0])
  const { image, edge } = useLogoImage(sprite)
  const knobs = useSettledKnobs()
  const types = logoConfig.type_OPTIONS
  const pages = logoTypePages(types)
  const [page, setPage] = useState(() => pageOfLogoType(types, current))
  // Follow a Type picked elsewhere (a preset, Auto) to its page.
  useEffect(() => { setPage(pageOfLogoType(types, current)) }, [types, current])

  const { pick, pickerProps } = useOptionLock('logoType')
  const handlePick = useCallback((type: LogoType): void => pick({
    option: type,
    name: logoTypeName(window.config, type),
    isOn: ({ logo }) => logo.type.value === type,
    apply: () => updateConfigItem('logo', 'type', type),
  }), [pick, updateConfigItem])

  const shown = pages[Math.min(page, pages.length - 1)] ?? []
  return (
    <div className={`fractal-types logo-types${compact ? ' logo-types--compact' : ''}`} {...pickerProps} {...tourTarget('types-logo')}>
      <div className='fractal-types__row' role='group' aria-label='Logo type'>
        {shown.map((type) => {
          const index = types.indexOf(type)
          return (
            <TypeButton
              key={type}
              type={type}
              label={typeItem.labels[index] ?? type}
              description={typeItem.optionDescriptions?.[index] ?? ''}
              selected={type === current}
              image={image}
              edge={edge}
              knobs={knobs}
              onPick={handlePick}
            />
          )
        })}
      </div>
      {pages.length > 1 && (
        <div className='logo-types__pager'>
          <button type='button' aria-label='Previous logo types' disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>←</button>
          <span>{page + 1} / {pages.length}</span>
          <button type='button' aria-label='More logo types' disabled={page >= pages.length - 1} onClick={() => setPage((p) => Math.min(pages.length - 1, p + 1))}>→</button>
        </div>
      )}
    </div>
  )
}
