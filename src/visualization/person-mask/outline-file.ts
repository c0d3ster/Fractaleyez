import type { Mask, PersonShape } from './masks'

// The people in a clip, found ahead of time (scripts/clip-outlines.js) and played with it. A file is gzipped, and holds:
//   - the length of the header (4 bytes, little endian) and the header as JSON
//   - how many people each frame has (a byte each)
//   - each person's box, four 16-bit shares of the frame (little endian), frame after frame
//   - each person's grid, frame after frame. Its values are kept in steps of STEP, which are too fine to see once the edge is drawn.

const VERSION = 1
export const STEP = 8
const SHARES = 0xffff

type Header = { version: number; fps: number; width: number; height: number; frames: number; clip: string }

export type OutlineFrames = {
  fps: number
  width: number
  height: number
  /** The SHA-256 of the clip they were made from, to tell when it has changed since. */
  clip: string
  /** The people in each frame, the largest first. */
  frames: readonly (readonly PersonShape[])[]
}

const isHeader = (value: unknown): value is Header =>
  typeof value === 'object' && value !== null && 'version' in value && value.version === VERSION
  && 'fps' in value && typeof value.fps === 'number' && value.fps > 0
  && 'width' in value && typeof value.width === 'number' && 'height' in value && typeof value.height === 'number'
  && 'frames' in value && typeof value.frames === 'number' && 'clip' in value && typeof value.clip === 'string'

const pipe = async (bytes: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(through)).arrayBuffer())

export const packOutlines = async ({ fps, width, height, clip, frames }: OutlineFrames): Promise<Uint8Array<ArrayBuffer>> => {
  const header = new TextEncoder().encode(JSON.stringify({ version: VERSION, fps, width, height, frames: frames.length, clip } satisfies Header))
  const people = frames.flat()
  const cells = width * height
  const boxesAt = 4 + header.length + frames.length
  const gridsAt = boxesAt + people.length * 8
  const bytes = new Uint8Array(gridsAt + people.length * cells)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, header.length, true)
  bytes.set(header, 4)
  bytes.set(frames.map((frame) => frame.length), 4 + header.length)
  people.forEach(({ box, cells: { data } }, person) => {
    box.forEach((side, i) => view.setUint16(boxesAt + person * 8 + i * 2, Math.round(Math.min(1, Math.max(0, side)) * SHARES), true))
    data.forEach((value, i) => {
      bytes[gridsAt + person * cells + i] = Math.floor(value / STEP)
    })
  })
  return pipe(bytes, new CompressionStream('gzip'))
}

const mergeGrids = (people: readonly PersonShape[], width: number, height: number): Mask => {
  const [first] = people
  if (first && people.length === 1) return first.cells
  const data = new Uint8Array(width * height)
  people.forEach(({ cells }) => cells.data.forEach((value, i) => {
    if (value > (data[i] ?? 0)) data[i] = value
  }))
  return { data, width, height }
}

export type OutlineFrame = { mask: Mask; people: readonly PersonShape[] }

/** The outlines of one clip, unpacked. */
export type ClipOutlines = {
  clip: string
  fps: number
  frameCount: number
  /** Nobody is in any frame. */
  isEmpty: boolean
  /** The frame that shows at this time into the clip, in seconds. */
  at: (seconds: number) => OutlineFrame
}

// A frame's time comes in whole microseconds, so it can be a hair before the frame it is of.
const EARLY = 0.1

export const unpackOutlines = async (packed: Uint8Array<ArrayBuffer>): Promise<ClipOutlines> => {
  const bytes = await pipe(packed, new DecompressionStream('gzip'))
  const view = new DataView(bytes.buffer)
  const headerEnd = 4 + view.getUint32(0, true)
  const header: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(4, headerEnd)))
  if (!isHeader(header)) throw new Error('This is not an outlines file')
  const { fps, width, height, frames: frameCount, clip } = header
  const cells = width * height
  const counts = bytes.subarray(headerEnd, headerEnd + frameCount)
  const total = counts.reduce((sum, count) => sum + count, 0)
  const boxesAt = headerEnd + frameCount
  const gridsAt = boxesAt + total * 8
  if (bytes.length !== gridsAt + total * cells) throw new Error('The outlines file is cut short')
  const side = (person: number, i: number): number => view.getUint16(boxesAt + person * 8 + i * 2, true) / SHARES
  const readPerson = (person: number): PersonShape => {
    const at = gridsAt + person * cells
    // The middle of the step, except that nothing stays nothing.
    const data = bytes.slice(at, at + cells).map((step) => (step === 0 ? 0 : step * STEP + STEP / 2))
    return { box: [side(person, 0), side(person, 1), side(person, 2), side(person, 3)], cells: { data, width, height } }
  }
  let first = 0
  const starts = Array.from(counts, (count) => {
    const start = first
    first += count
    return start
  })
  return {
    clip,
    fps,
    frameCount,
    isEmpty: total === 0,
    at: (seconds) => {
      const index = Math.min(frameCount - 1, Math.max(0, Math.floor(seconds * fps + EARLY)))
      const start = starts[index] ?? 0
      const people = Array.from({ length: counts[index] ?? 0 }, (_, i) => readPerson(start + i))
      return { mask: mergeGrids(people, width, height), people }
    },
  }
}

const overlapOf = (a: PersonShape['box'], b: PersonShape['box']): number => {
  const area = ([left, top, right, bottom]: PersonShape['box']): number => Math.max(0, right - left) * Math.max(0, bottom - top)
  const shared = area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])])
  return shared / (area(a) + area(b) - shared || 1)
}

// How many frames to either side a person is looked for, and how much of their box has to be shared with one there.
const AROUND = 12
const SAME_PERSON = 0.2

/** Leaves out whoever is there for a moment only, like a reflection the model takes for a person now and then: they are missing from most frames around. */
export const dropBlips = (frames: OutlineFrames['frames']): PersonShape[][] => frames.map((people, index) => {
  const around = [...frames.slice(Math.max(0, index - AROUND), index), ...frames.slice(index + 1, index + 1 + AROUND)]
  return people.filter(({ box }) => around.filter((others) => others.some((other) => overlapOf(box, other.box) > SAME_PERSON)).length * 2 >= around.length)
})
