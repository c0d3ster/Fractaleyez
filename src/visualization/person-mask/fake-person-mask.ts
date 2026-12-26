import * as THREE from 'three'

import type { CameraFrame, MaskedFrame, PersonMaskSource } from './person-mask-source'

const WIDTH = 128
const HEIGHT = 72
// The person walks from side to side around the middle, this far each way (a share of the frame's width) and this long there and back.
const WALK_REACH = 0.25
const WALK_PERIOD_MS = 8000
// The outline, in frame heights from the top: a round head over an oval body that runs off the bottom edge.
const HEAD = { y: 0.3, radiusX: 0.11, radiusY: 0.14 }
const BODY = { y: 0.95, radiusX: 0.24, radiusY: 0.52 }
// How far around the outline the mask fades from 1 to 0, as a share of each oval's radius.
const EDGE = 0.08

/** How far inside an oval centered on `centerX` a point is, from 1 (inside) to 0 (outside). All in frame heights. */
const insideOval = (x: number, y: number, centerX: number, oval: typeof HEAD): number => {
  const distance = Math.hypot((x - centerX) / oval.radiusX, (y - oval.y) / oval.radiusY)
  return Math.min(Math.max((1 + EDGE - distance) / (2 * EDGE), 0), 1)
}

/** Stands in for the model: one person-shaped outline walking from side to side, whatever the camera shows. Each frame's mask is ready at once. */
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
    this.draw()
    this.latest = { frame, takenFrom: frame, mask: this.mask, cells: { data: this.pixels, width: WIDTH, height: HEIGHT }, hasPeople: true, arrivedAt }
  }

  getLatest = (): MaskedFrame | null => this.latest

  dispose = (): void => {
    this.latest = null
    this.mask.dispose()
  }

  private draw = (): void => {
    const aspect = WIDTH / HEIGHT
    const personX = (0.5 + WALK_REACH * Math.sin((this.elapsedMs / WALK_PERIOD_MS) * 2 * Math.PI)) * aspect
    for (let row = 0; row < HEIGHT; row++) {
      const y = (row + 0.5) / HEIGHT
      for (let column = 0; column < WIDTH; column++) {
        const x = ((column + 0.5) / WIDTH) * aspect
        const person = Math.max(insideOval(x, y, personX, HEAD), insideOval(x, y, personX, BODY))
        this.pixels[row * WIDTH + column] = Math.round(person * 255)
      }
    }
    this.mask.needsUpdate = true
  }
}
