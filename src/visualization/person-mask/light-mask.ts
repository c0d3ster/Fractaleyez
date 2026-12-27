import type { FoundPeople } from './people-model'
import type { Mask, PersonShape } from './masks'

// Turns what the light model gives, how likely each pixel is a person, into the mask and the people the regions and effects use.

const EDGE = 128
/** The model's picture and answer are this many pixels a side, and the mask is half that: finer than the large model's 78, and quick to go through. */
export const LIGHT_INPUT_SIZE = 256
export const LIGHT_MASK_SIZE = LIGHT_INPUT_SIZE / 2
/** Each person's own grid, which only has to show where the head is. */
const PERSON_SIZE = LIGHT_MASK_SIZE / 2
/** A patch smaller than this share of the picture, or of the largest patch, is a shadow or a chair and not someone. */
const MIN_SHARE = 0.005
const MIN_OF_LARGEST = 0.15

/** RGBA pixels as the model takes them: `1x3xSxS`, from 0 to 1. */
export const toLightInput = (pixels: Uint8ClampedArray, size = LIGHT_INPUT_SIZE): Float32Array => {
  const count = size * size
  const input = new Float32Array(count * 3)
  for (let index = 0; index < count; index++) {
    for (let channel = 0; channel < 3; channel++) input[channel * count + index] = (pixels[index * 4 + channel] ?? 0) / 255
  }
  return input
}

/** Half as wide and tall, each cell the average of the four it covers. */
const halve = (size: number, at: (index: number) => number): Uint8Array<ArrayBuffer> => {
  const half = size / 2
  const data = new Uint8Array(half * half)
  for (let row = 0; row < half; row++) {
    for (let column = 0; column < half; column++) {
      const first = 2 * (row * size + column)
      data[row * half + column] = Math.round((at(first) + at(first + 1) + at(first + size) + at(first + size + 1)) / 4)
    }
  }
  return data
}

type Patch = { cells: number[]; box: PersonShape['box'] }

/** The patches of cells on the person that touch each other, side to side or up and down. */
const patchesIn = ({ data, width, height }: Mask): Patch[] => {
  const seen = new Uint8Array(data.length)
  const patches: Patch[] = []
  data.forEach((value, start) => {
    if (value < EDGE || seen[start]) return
    const cells = [start]
    seen[start] = 1
    let [left, top, right, bottom] = [width, height, 0, 0]
    // `cells` grows while it is gone through.
    for (const index of cells) {
      const column = index % width
      const row = (index - column) / width
      left = Math.min(left, column)
      right = Math.max(right, column + 1)
      top = Math.min(top, row)
      bottom = Math.max(bottom, row + 1)
      const next = [column > 0 ? index - 1 : -1, column + 1 < width ? index + 1 : -1, row > 0 ? index - width : -1, row + 1 < height ? index + width : -1]
      for (const other of next) {
        if (other < 0 || seen[other] || (data[other] ?? 0) < EDGE) continue
        seen[other] = 1
        cells.push(other)
      }
    }
    patches.push({ cells, box: [left / width, top / height, right / width, bottom / height] })
  })
  return patches.sort((a, b) => b.cells.length - a.cells.length)
}

/**
 * The mask of everyone and each person on their own, the largest first. The model does not tell people apart, so each patch counts as one:
 * two people who overlap are one until they part.
 */
export const peopleFromLikelihood = (likelihood: Float32Array): FoundPeople => {
  const size = LIGHT_MASK_SIZE
  const everyone = halve(LIGHT_INPUT_SIZE, (index) => (likelihood[index] ?? 0) * 255)
  const patches = patchesIn({ data: everyone, width: size, height: size })
  const least = Math.max(MIN_SHARE * size * size, MIN_OF_LARGEST * (patches[0]?.cells.length ?? 0))
  const [kept, dropped] = [patches.filter(({ cells }) => cells.length >= least), patches.filter(({ cells }) => cells.length < least)]
  for (const { cells } of dropped) for (const index of cells) everyone[index] = 0
  const people = kept.map(({ cells, box }): PersonShape => {
    if (kept.length === 1) return { box, cells: { data: halve(size, (index) => everyone[index] ?? 0), width: PERSON_SIZE, height: PERSON_SIZE } }
    const own = new Uint8Array(size * size)
    for (const index of cells) own[index] = everyone[index] ?? 0
    return { box, cells: { data: halve(size, (index) => own[index] ?? 0), width: PERSON_SIZE, height: PERSON_SIZE } }
  })
  return { mask: { data: everyone, width: size, height: size }, people }
}
