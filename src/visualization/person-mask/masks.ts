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

/** Whether any of it is a person. */
export const hasPeople = ({ data }: Mask): boolean => data.some((value) => value >= EDGE)

/** How much of the frame is people, from 0 to 1. */
export const markedShare = (data: Uint8Array): number => data.reduce((count, value) => count + (value >= EDGE ? 1 : 0), 0) / data.length
