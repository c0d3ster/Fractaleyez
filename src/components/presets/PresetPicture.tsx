import React, { useEffect, useRef } from 'react'

import { buildColorState } from '../../config/colorState'
import { useAfterStartup } from '../../utils/afterStartup'
import { presetSpriteSrc } from '../../utils/presetSpriteSrc'
import { getFractalFamily } from '../../visualization/fractal-families'
import { sliderToPath, tourPoint } from '../../visualization/tour-path'
import { drawEscapeCounts } from '../config/escapeMapColors'
import { squareWithColor, vividColor, vividHue } from '../config/fractalThumbnail'
import type { FractalPicture, PresetPictureSource } from './presetSummary'

// Three times the size it is shown at, for high-density screens.
const SIZE = 84
// What stands for the camera's picture, which a list cannot show: the room behind a person, and the person themselves.
const ROOM_COLOR = '#26262b'
const PERSON_COLOR = '#b9b9c2'
// With less of it colored the picture is a black square at this size.
const MIN_COLORED_SHARE = 0.22
// How strongly a fractal on a person is tinted, so its black parts still show the person's shape.
const PERSON_TINT = 0.4

/** A head and shoulders, for the live camera. */
const personPath = (): Path2D => {
  const path = new Path2D()
  path.arc(SIZE * 0.5, SIZE * 0.34, SIZE * 0.18, 0, Math.PI * 2)
  path.ellipse(SIZE * 0.5, SIZE, SIZE * 0.38, SIZE * 0.42, 0, 0, Math.PI * 2)
  return path
}

// The counts take the time and the colors do not, and the list draws its tiles again on every page and pack.
const countsByShape = new Map<string, Float32Array>()

const countsOf = ({ family: index, tour, shape }: FractalPicture): Float32Array => {
  const key = shape ? `${index}:${shape.re},${shape.im}` : `${index}:${tour}`
  const known = countsByShape.get(key)
  if (known) return known
  const family = getFractalFamily(index)
  const counts = squareWithColor(family, SIZE, shape ?? tourPoint(family.tour, sliderToPath(family, tour / 100)), MIN_COLORED_SHARE)
  countsByShape.set(key, counts)
  return counts
}

const drawFractal = (canvas: HTMLCanvasElement, picture: FractalPicture): void => {
  const counts = countsOf(picture)
  const color = buildColorState(picture.color)
  drawEscapeCounts(canvas, counts, vividHue(counts, color), color)
  const context = canvas.getContext('2d')
  if (!context || picture.shows === 'everywhere' || picture.people) return
  if (picture.shows === 'background') {
    context.fillStyle = PERSON_COLOR
    context.fill(personPath())
    return
  }
  context.globalCompositeOperation = 'lighter'
  context.globalAlpha = PERSON_TINT
  context.fillStyle = vividColor(color)
  context.fillRect(0, 0, SIZE, SIZE)
  context.globalAlpha = 1
  context.globalCompositeOperation = 'destination-in'
  context.fill(personPath())
  context.globalCompositeOperation = 'destination-over'
  context.fillStyle = picture.showsRoom ? ROOM_COLOR : '#000'
  context.fillRect(0, 0, SIZE, SIZE)
  context.globalCompositeOperation = 'source-over'
}

const FractalTile = ({ picture }: { picture: FractalPicture }): React.ReactElement => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  // Like the Type thumbnails, it waits until startup has settled.
  const ready = useAfterStartup()
  useEffect(() => {
    if (ready && canvasRef.current) drawFractal(canvasRef.current, picture)
  }, [ready, picture])
  return (
    <>
      <canvas ref={canvasRef} className='preset-sprite' width={SIZE} height={SIZE} aria-hidden />
      {picture.people && <img src={picture.people} alt='' className='preset-sprite preset-sprite--video preset-sprite--over' />}
    </>
  )
}

type PresetPictureProps = {
  /** What stands for the preset (see presetPicture), or undefined when only its stored sprite is known. */
  source: PresetPictureSource | undefined
  sprite: string
  userSprite?: string
}

/** The small square picture next to a preset's name. */
export const PresetPicture = ({ source, sprite, userSprite }: PresetPictureProps): React.ReactElement => {
  if (source?.kind === 'fractal') return <FractalTile picture={source} />
  if (source?.kind === 'blank') return <span className='preset-sprite preset-sprite--blank' aria-hidden />
  if (source?.kind === 'clip') return <img src={source.src} alt='' className='preset-sprite preset-sprite--video' />
  const own = source?.kind === 'sprite' ? source.sprite : null
  return <img src={presetSpriteSrc(own ?? sprite, userSprite)} alt='' className='preset-sprite' />
}
