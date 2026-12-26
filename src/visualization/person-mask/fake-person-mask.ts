import * as THREE from 'three'

import type { Mask } from './masks'
import type { CameraFrame, MaskedFrame, PersonMaskSource } from './person-mask-source'

const WIDTH = 128
const HEIGHT = 72
const ASPECT = WIDTH / HEIGHT
// The person walks from side to side around the middle, this far each way (a share of the frame's width) and this long there and back.
const WALK_REACH = 0.25
const WALK_PERIOD_MS = 8000
// The outline, in frame heights from the top: a round head over an oval body that runs off the bottom edge.
const HEAD = { y: 0.3, radiusX: 0.11, radiusY: 0.14 }
const BODY = { y: 0.95, radiusX: 0.24, radiusY: 0.52 }
// The head sways to either side of the body by up to this much (in frame heights), twice per walk, so there is a lean to follow.
const HEAD_LEAN = 0.08
// How far around the outline the mask fades from 1 to 0, as a share of each oval's radius.
const EDGE = 0.08

/** How far inside an oval centered on `centerX` a point is, from 1 (inside) to 0 (outside). All in frame heights. */
const insideOval = (x: number, y: number, centerX: number, oval: typeof HEAD): number => {
  const distance = Math.hypot((x - centerX) / oval.radiusX, (y - oval.y) / oval.radiusY)
  return Math.min(Math.max((1 + EDGE - distance) / (2 * EDGE), 0), 1)
}

/**
 * Stands in for the model: one person-shaped outline walking from side to side and swaying as it goes, whatever the camera shows. Each
 * frame's mask is ready at once.
 */
export class FakePersonMask implements PersonMaskSource {
  private readonly pixels = new Uint8Array(WIDTH * HEIGHT)
  private readonly mask = new THREE.DataTexture(this.pixels, WIDTH, HEIGHT, THREE.RedFormat)
  private latest: MaskedFrame | null = null
  private elapsedMs = 0

  constructor() {
    this.mask.minFilter = THREE.LinearFilter
    this.mask.magFilter = THREE.LinearFilter
  }

  update = (frame: CameraFrame | null, deltaTime: number, arrivedAt = performance.now()): void => {
    this.elapsedMs += deltaTime
    if (!frame) {
      this.latest = null
      return
    }
    const { personX, headX } = this.draw()
    const cells: Mask = { data: this.pixels, width: WIDTH, height: HEIGHT }
    const [body, head] = [BODY.radiusX * (1 + EDGE), HEAD.radiusX * (1 + EDGE)]
    const box: [number, number, number, number] = [
      Math.min(personX - body, headX - head) / ASPECT,
      HEAD.y - HEAD.radiusY * (1 + EDGE),
      Math.max(personX + body, headX + head) / ASPECT,
      1,
    ]
    this.latest = { frame, takenFrom: frame, mask: this.mask, cells, people: [{ box, cells }], hasPeople: true, arrivedAt }
  }

  getLatest = (): MaskedFrame | null => this.latest

  dispose = (): void => {
    this.latest = null
    this.mask.dispose()
  }

  /** Draws the outline and returns where the middles of its body and its head are, in frame heights from the left. */
  private draw = (): { personX: number; headX: number } => {
    const aspect = ASPECT
    const phase = (this.elapsedMs / WALK_PERIOD_MS) * 2 * Math.PI
    const personX = (0.5 + WALK_REACH * Math.sin(phase)) * aspect
    const headX = personX + HEAD_LEAN * Math.sin(2 * phase)
    for (let row = 0; row < HEIGHT; row++) {
      const y = (row + 0.5) / HEIGHT
      for (let column = 0; column < WIDTH; column++) {
        const x = ((column + 0.5) / WIDTH) * aspect
        const person = Math.max(insideOval(x, y, headX, HEAD), insideOval(x, y, personX, BODY))
        this.pixels[row * WIDTH + column] = Math.round(person * 255)
      }
    }
    this.mask.needsUpdate = true
    return { personX, headX }
  }
}
