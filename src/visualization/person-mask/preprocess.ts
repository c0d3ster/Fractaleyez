// The model's input, ported from browser-vision-bench (src/lib/preprocess.ts).

const MEAN = [0.485, 0.456, 0.406] as const
const STD = [0.229, 0.224, 0.225] as const
const CHANNELS = [0, 1, 2] as const

export type Pixels = { data: Uint8ClampedArray; width: number; height: number }

type Sample = { low: number; high: number; weight: number }

/** Half-pixel bilinear sample positions along one axis, without antialiasing (torchvision's `antialias=False`). */
const sampleAxis = (source: number, target: number): Sample[] =>
  Array.from({ length: target }, (_, i) => {
    const position = Math.max(0, (i + 0.5) * (source / target) - 0.5)
    const low = Math.min(source - 1, Math.floor(position))
    return { low, high: Math.min(source - 1, low + 1), weight: position - low }
  })

/** Stretches RGBA pixels to a square and normalizes them into RF-DETR's `1x3xSxS` input, the way its `predict()` does. */
export const preprocess = ({ data, width, height }: Pixels, size: number): Float32Array => {
  const out = new Float32Array(size * size * 3)
  const columns = sampleAxis(width, size)
  const rows = sampleAxis(height, size)
  const at = (index: number): number => data[index] ?? 0
  CHANNELS.forEach((channel) => {
    const scale = 1 / (255 * STD[channel])
    const shift = MEAN[channel] / STD[channel]
    let next = channel * size * size
    for (const row of rows) {
      const top = row.low * width
      const bottom = row.high * width
      for (const column of columns) {
        const upper = at((top + column.low) * 4 + channel) * (1 - column.weight) + at((top + column.high) * 4 + channel) * column.weight
        const lower = at((bottom + column.low) * 4 + channel) * (1 - column.weight) + at((bottom + column.high) * 4 + channel) * column.weight
        out[next++] = (upper * (1 - row.weight) + lower * row.weight) * scale - shift
      }
    }
  })
  return out
}
