import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { shiftProjection } from './logo-projection'

const camera = (): THREE.PerspectiveCamera => {
  const result = new THREE.PerspectiveCamera(60, 16 / 9, 1, 1000)
  result.updateMatrixWorld()
  return result
}

/** Where a point in the camera's view space lands on the screen, -1..1 with y up. */
const onScreen = (cam: THREE.PerspectiveCamera, x: number, y: number, z: number): THREE.Vector3 =>
  new THREE.Vector3(x, y, z).applyMatrix4(cam.projectionMatrix)

describe('shiftProjection', () => {
  it('puts every depth on the camera axis at the chosen spot', () => {
    const cam = camera()
    shiftProjection(cam, 0.7, -0.5)
    for (const z of [-5, -10, -40]) {
      const point = onScreen(cam, 0, 0, z)
      expect(point.x).toBeCloseTo(0.7)
      expect(point.y).toBeCloseTo(-0.5)
    }
  })

  it('moves the picture without scaling it, so a face-on object keeps its size and shape', () => {
    const plain = camera()
    const shifted = camera()
    shiftProjection(shifted, 0.6, 0.4)
    const span = (cam: THREE.PerspectiveCamera): number => onScreen(cam, 1, 0, -10).x - onScreen(cam, -1, 0, -10).x
    expect(span(shifted)).toBeCloseTo(span(plain))
  })

  it('is absolute, so applying it again or after a resize gives the same projection', () => {
    const cam = camera()
    shiftProjection(cam, 0.3, 0.2)
    shiftProjection(cam, 0.3, 0.2)
    cam.aspect = 4 / 3
    cam.updateProjectionMatrix()
    shiftProjection(cam, 0.3, 0.2)
    expect(onScreen(cam, 0, 0, -10).x).toBeCloseTo(0.3)
    const roundTrip = onScreen(cam, 0, 0, -10).applyMatrix4(cam.projectionMatrixInverse)
    expect(roundTrip.z).toBeCloseTo(-10)
  })
})
