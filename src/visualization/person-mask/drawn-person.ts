import type { Mask, PersonShape } from './masks'

// People drawn into a mask the way the model gives one, for the tests of whatever follows a person (HeadTracker, PeopleFollow). Everything
// is in frame heights, so a shape is drawn as it looks on the screen, whatever the frame's proportions.

export const GRID = 78
/** How far either side of the outline the mask goes from 0 to 255, in frame heights: about a cell, like the model's soft edge. */
const SOFT = 0.015

type Point = { x: number; y: number }
type Limb = { from: Point; to: Point; radius: number }

export type DrawnPerson = {
  /** Where the hips are: x in frame heights from the left, y from the top. */
  x: number
  y: number
  /** The radius of the head, which everything else is in proportion to. */
  head: number
  /** How far the whole body leans, in radians clockwise as seen. 0 by default. */
  lean?: number
  /** Arms raised past the top of the head. None by default. */
  raised?: readonly ('left' | 'right')[]
  /** The hands meet over the head, so the head is no longer a top of the outline. */
  joined?: boolean
  /** The shoulders are up beside the head, so no neck shows. */
  shrugged?: boolean
}

/** How far above the hips the middle of a drawn person's head is, in head radii. The head is 1.3 times as tall as it is wide. */
export const HEAD_HEIGHT = 7.8

const distanceTo = ({ x, y }: Point, { from, to }: Limb): number => {
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const along = Math.min(1, Math.max(0, ((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(x - from.x - dx * along, y - from.y - dy * along)
}

/** The parts of a person as capsules: a torso with round shoulders, a head on a short neck, and any raised arms. `u` is to their right as seen, `v` up, in head radii. */
const limbsOf = ({ x, y, head, lean = 0, raised = [], joined = false, shrugged = false }: DrawnPerson): Limb[] => {
  const at = (u: number, v: number): Point => ({
    x: x + head * (u * Math.cos(lean) + v * Math.sin(lean)),
    y: y + head * (u * Math.sin(lean) - v * Math.cos(lean)),
  })
  const limb = (from: [number, number], to: [number, number], radius: number): Limb => ({ from: at(...from), to: at(...to), radius: radius * head })
  return [
    limb([0, 0], [0, 4.2], 2),
    limb([0, HEAD_HEIGHT - 0.3], [0, HEAD_HEIGHT + 0.3], 1),
    limb([0, 6], [0, 7], 0.45),
    ...(shrugged ? [limb([-1.5, 5.6], [1.5, 5.6], 1.1)] : []),
    ...raised.map((side) => {
      const sign = side === 'left' ? -1 : 1
      return limb([sign * 1.9, 4.6], joined ? [0, 11] : [sign * 2.6, 10.2], 0.45)
    }),
  ]
}

/** The middle of the head of a drawn person, as shares of the frame's width and height. */
export const headOfDrawn = ({ x, y, head, lean = 0 }: DrawnPerson, aspect: number): Point => ({
  x: (x + head * HEAD_HEIGHT * Math.sin(lean)) / aspect,
  y: y - head * HEAD_HEIGHT * Math.cos(lean),
})

/** One person in a grid of their own, with the box around them. */
export const drawPerson = (person: DrawnPerson, aspect: number): PersonShape => {
  const limbs = limbsOf(person)
  const data = new Uint8Array(GRID * GRID)
  const box: PersonShape['box'] = [1, 1, 0, 0]
  for (let row = 0; row < GRID; row++) {
    for (let column = 0; column < GRID; column++) {
      const point = { x: ((column + 0.5) / GRID) * aspect, y: (row + 0.5) / GRID }
      const inside = Math.max(...limbs.map((limb) => limb.radius - distanceTo(point, limb)))
      const value = Math.round(Math.min(255, Math.max(0, 128 + (127 * inside) / SOFT)))
      data[row * GRID + column] = value
      if (value < 128) continue
      box[0] = Math.min(box[0], column / GRID)
      box[1] = Math.min(box[1], row / GRID)
      box[2] = Math.max(box[2], (column + 1) / GRID)
      box[3] = Math.max(box[3], (row + 1) / GRID)
    }
  }
  return { box, cells: { data, width: GRID, height: GRID } }
}

/** Everyone in one mask, as the model merges them. */
export const mergeDrawn = (people: readonly PersonShape[]): Mask => {
  const data = new Uint8Array(GRID * GRID)
  people.forEach(({ cells }) => cells.data.forEach((value, index) => {
    if (value > (data[index] ?? 0)) data[index] = value
  }))
  return { data, width: GRID, height: GRID }
}
