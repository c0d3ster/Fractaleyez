import type { Detection } from './decode'

/** One mask for everyone, stretched over the whole frame, first row at the top. 128 is the edge, 255 is certain. */
export type Mask = { data: Uint8Array<ArrayBuffer>; width: number; height: number }

const EDGE = 128
/** Scores past this many logits are certain either way. Keeping the slope around the edge lets it scale up smoothly. */
const LOGIT_RANGE = 8

const fromLogit = (logit: number): number => Math.max(0, Math.min(255, EDGE + (logit * 127) / LOGIT_RANGE))

/** RF-DETR gives each find its own small grid over the whole frame; a pixel takes the surest one. From browser-vision-bench (src/lib/masks.ts). */
export const maskFromGrids = (people: readonly Pick<Detection, 'query'>[], logits: Float32Array, width: number, height: number): Mask => {
  const size = width * height
  const data = new Uint8Array(size)
  people.forEach(({ query }) => {
    logits.subarray(query * size, (query + 1) * size).forEach((logit, i) => {
      const value = fromLogit(logit)
      if (value > (data[i] ?? 0)) data[i] = value
    })
  })
  return { data, width, height }
}

/**
 * One person on their own: the model's grid for them alone, which `maskFromGrids` merges away, and the box it found them in. Whoever
 * follows one person out of several (HeadTracker) reads these.
 */
export type PersonShape = {
  /** Left, top, right and bottom, as shares of the frame's width and height. Not mirrored. */
  box: [number, number, number, number]
  /** Laid out like the mask of everyone: the whole frame, first row at the top, 128 on the outline. */
  cells: Mask
}

/** The most people kept apart. Past it the smallest are left out, since nothing follows them. */
export const MAX_SHAPES = 4

const boxArea = ([left, top, right, bottom]: Detection['box']): number => (right - left) * (bottom - top)

/** Each person's own grid and box, the largest box first. `frameWidth` and `frameHeight` are what the boxes are measured in. */
export const shapesFromGrids = (
  people: readonly Pick<Detection, 'query' | 'box'>[],
  logits: Float32Array,
  width: number,
  height: number,
  frameWidth: number,
  frameHeight: number,
): PersonShape[] => {
  const size = width * height
  return [...people]
    .sort((a, b) => boxArea(b.box) - boxArea(a.box))
    .slice(0, MAX_SHAPES)
    .map(({ query, box: [left, top, right, bottom] }) => ({
      box: [left / frameWidth, top / frameHeight, right / frameWidth, bottom / frameHeight],
      cells: { data: Uint8Array.from(logits.subarray(query * size, (query + 1) * size), fromLogit), width, height },
    }))
}

/** Whether any of it is a person. */
export const hasPeople = ({ data }: Mask): boolean => data.some((value) => value >= EDGE)

/** How much of the frame is people, from 0 to 1. */
export const markedShare = (data: Uint8Array): number => data.reduce((count, value) => count + (value >= EDGE ? 1 : 0), 0) / data.length
