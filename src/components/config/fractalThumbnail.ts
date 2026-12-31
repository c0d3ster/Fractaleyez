import type { Complex, FractalFamily } from '../../visualization/fractal-families'
import type { ColorState } from '../../config/colorState'
import { sampleLut } from '../../config/paletteLut'
import { MAP_MAX_ITER, PALETTE_PER_COUNT } from './escapeMapColors'

const THUMB_MAX_ITER = 60
// How many squares wide squareWithColor looks.
const WIDE = 3

const middleOfTour = ({ tour }: FractalFamily): Complex => {
  const [re, im] = tour[Math.floor(tour.length / 2)] ?? [0, 0]
  return { re, im }
}

/**
 * Escape counts for a small picture of the family, framed like the widest Scale: its Julia set at `shape`, or at the middle of its tour
 * (where the Morph slider starts). Painted with drawEscapeCounts, so one set of counts does for any palette.
 */
export const thumbnailCounts = (family: FractalFamily, width: number, height: number, shape: Complex = middleOfTour(family)): Float32Array => {
  const counts = new Float32Array(width * height)
  const radius = family.wholeSetRadius
  const orbit: [number, number] = [0, 0]
  const { thumbnailPixel } = family
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (thumbnailPixel) {
        counts[y * width + x] = thumbnailPixel(((x / (width - 1)) * 2 - 1) * (width / height), 1 - (y / (height - 1)) * 2, 2 / (height - 1), shape)
        continue
      }
      orbit[0] = family.wholeSetCenter.re + ((x / (width - 1)) * 2 - 1) * radius * (width / height)
      orbit[1] = family.wholeSetCenter.im + (1 - (y / (height - 1)) * 2) * radius
      let escapedAt = -1
      for (let n = 0; n < THUMB_MAX_ITER; n++) {
        family.step(orbit, shape.re, shape.im)
        if (family.escaped(orbit[0], orbit[1])) {
          escapedAt = Math.min(n, MAP_MAX_ITER)
          break
        }
      }
      counts[y * width + x] = escapedAt
    }
  }
  return counts
}

/** How much of the picture has a color, from 0 to 1: the rest never escapes and is black. */
export const coloredShare = (counts: Float32Array): number => counts.reduce((sum, count) => sum + (count >= 0 ? 1 : 0), 0) / counts.length

const columnColored = (counts: Float32Array, width: number, x: number): number => {
  let colored = 0
  for (let at = x; at < counts.length; at += width) if ((counts[at] ?? -1) >= 0) colored++
  return colored
}

/**
 * A square of the picture `size` high: the middle, or when that is nearly all black (Bouquet's color is off to one side) the nearest place
 * sideways with at least `minShare` of it colored, or the most colored one there is.
 */
export const squareWithColor = (family: FractalFamily, size: number, shape: Complex, minShare: number): Float32Array => {
  const middle = thumbnailCounts(family, size, size, shape)
  if (coloredShare(middle) >= minShare) return middle
  const width = size * WIDE
  const wide = thumbnailCounts(family, width, size, shape)
  const columns = Array.from({ length: width }, (_, x) => columnColored(wide, width, x))
  const shareAt = (from: number): number => columns.slice(from, from + size).reduce((sum, colored) => sum + colored, 0) / (size * size)
  const center = (width - size) / 2
  const nearestFirst = Array.from({ length: width - size + 1 }, (_, at) => at).sort((a, b) => Math.abs(a - center) - Math.abs(b - center))
  const left = nearestFirst.find((at) => shareAt(at) >= minShare) ?? nearestFirst.reduce((best, at) => (shareAt(at) > shareAt(best) ? at : best))
  return Float32Array.from({ length: size * size }, (_, i) => wide[Math.floor(i / size) * width + left + (i % size)] ?? -1)
}

/** The most common count among the points that escape: the big open area around the shape. */
const commonCount = (counts: Float32Array): number => {
  const tally = new Map<number, number>()
  counts.forEach((count) => {
    if (count >= 0) tally.set(count, (tally.get(count) ?? 0) + 1)
  })
  return [...tally].reduce((best, entry) => (entry[1] > best[1] ? entry : best), [0, 0])[0]
}

const PALETTE_SAMPLES = 64

/** Where in the palette (0 to 1) its most vivid color is. */
const vividPosition = (lut: Uint8Array): number => {
  const vividness = (position: number): number => {
    const channels = sampleLut(lut, position)
    // Mostly how far from gray it is, with some weight on brightness for a palette that is all gray.
    return Math.max(...channels) - Math.min(...channels) + 0.2 * Math.max(...channels)
  }
  return Array.from({ length: PALETTE_SAMPLES }, (_, i) => i / PALETTE_SAMPLES).reduce((a, b) => (vividness(b) > vividness(a) ? b : a))
}

/** The palette's most vivid color, as CSS. */
export const vividColor = ({ lut }: ColorState): string =>
  `rgb(${sampleLut(lut, vividPosition(lut)).map((channel) => Math.round(channel * 255)).join(' ')})`

/**
 * The hue that paints the open area in the palette's most vivid color. The visuals drift through the whole palette, so any place in it is
 * true to them, and one that starts out nearly black (Ember) would leave a small picture too dark to read.
 */
export const vividHue = (counts: Float32Array, { lut, cycles, phase }: ColorState): number => {
  const hue = vividPosition(lut) - commonCount(counts) * PALETTE_PER_COUNT * cycles - phase
  return hue - Math.floor(hue)
}
