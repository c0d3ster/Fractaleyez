// RF-DETR's answer turned into finds, ported from browser-vision-bench (src/lib/decode.ts) so both give the same mask for the same picture.

/** COCO's id for a person, which the model's classes are numbered by. */
export const PERSON = 1

export type Detection = {
  /** Pixel corners: left, top, right, bottom. */
  box: [number, number, number, number]
  score: number
  /** COCO category id. The official checkpoints use the sparse ids directly. */
  classId: number
  /** Which of the model's outputs this came from, to look up its mask. */
  query: number
}

type DecodeInput = {
  boxes: Float32Array
  logits: Float32Array
  width: number
  height: number
  threshold: number
}

const clamp = (value: number, max: number): number => Math.min(max, Math.max(0, value))

/**
 * RF-DETR's decode: a sigmoid per class, then the best query/class pairs overall (as many as there are queries). One query can give more
 * than one class. Ties keep the lower query/class index, like the Python decoder.
 */
export const decode = ({ boxes, logits, width, height, threshold }: DecodeInput): Detection[] => {
  const queries = boxes.length / 4
  const classes = logits.length / queries
  const logitAt = (index: number): number => logits[index] ?? -Infinity
  // Comparing logits is the same as comparing scores, and skips a sigmoid for every pair that is dropped.
  const lowest = Math.log(threshold / (1 - threshold))
  const kept: number[] = []
  logits.forEach((logit, i) => {
    if (logit > lowest) kept.push(i)
  })
  kept.sort((a, b) => logitAt(b) - logitAt(a) || a - b)
  return kept.slice(0, queries).map((index) => {
    const query = Math.floor(index / classes)
    const [x = 0, y = 0, boxWidth = 0, boxHeight = 0] = boxes.subarray(query * 4, query * 4 + 4)
    return {
      box: [
        clamp((x - boxWidth / 2) * width, width),
        clamp((y - boxHeight / 2) * height, height),
        clamp((x + boxWidth / 2) * width, width),
        clamp((y + boxHeight / 2) * height, height),
      ],
      score: 1 / (1 + Math.exp(-logitAt(index))),
      classId: index % classes,
      query,
    }
  })
}
