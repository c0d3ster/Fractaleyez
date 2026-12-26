import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { bendProjection, holdNearTunnel, TUNNEL_FAR, TUNNEL_HOLD_GLSL, TunnelBend, tunnelPivot } from './tunnel-projection'

/** The Orbit camera as CameraManager builds it, at the default Scale. */
const makeCamera = (x = 0, y = 0): THREE.PerspectiveCamera => {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 1, 4500)
  camera.position.set(x, y, 500)
  camera.lookAt(new THREE.Vector3(0, 0, -5))
  camera.updateMatrixWorld()
  return camera
}

/** Where a point of the scene lands on the screen, in -1..1. */
const onScreen = (camera: THREE.PerspectiveCamera, x: number, y: number, z: number): { x: number; y: number } => {
  const { x: screenX, y: screenY } = new THREE.Vector3(x, y, z).project(camera)
  return { x: screenX, y: screenY }
}

const PIVOT = tunnelPivot(500)

describe('bendProjection', () => {
  it('sends the far end of the tunnel to the spot, and leaves what is at the pivot where it was', () => {
    const camera = makeCamera()
    const before = { near: onScreen(camera, 40, -25, 500 - PIVOT), far: onScreen(camera, 0, 0, -1e7) }
    bendProjection(camera, 0.4, -0.3, PIVOT)
    const near = onScreen(camera, 40, -25, 500 - PIVOT)
    expect(near.x).toBeCloseTo(before.near.x, 6)
    expect(near.y).toBeCloseTo(before.near.y, 6)
    const far = onScreen(camera, 0, 0, -1e7)
    expect(before.far.x).toBeCloseTo(0, 6)
    expect(far.x).toBeCloseTo(0.4, 4)
    expect(far.y).toBeCloseTo(-0.3, 4)
  })

  it('moves the particles more the further away they are, and the near ones hardly', () => {
    const camera = makeCamera()
    const depths = [300, 500, 1000, 2000, 4000]
    const before = depths.map((depth) => onScreen(camera, 30, 0, 500 - depth).x)
    bendProjection(camera, 0.5, 0, PIVOT)
    const moved = depths.map((depth, index) => onScreen(camera, 30, 0, 500 - depth).x - (before[index] ?? 0))
    moved.forEach((shift, index) => expect(shift).toBeCloseTo(0.5 * (1 - PIVOT / (depths[index] ?? 1)), 6))
    expect(moved[0]).toBeLessThan(0.26)
    expect(moved[4]).toBeGreaterThan(0.45)
    expect([...moved].sort((a, b) => a - b)).toEqual(moved)
  })

  it('adds to the steering: the same shift whether the camera is in the middle or steered to a side', () => {
    const shiftAt = (camera: THREE.PerspectiveCamera): { x: number; y: number } => {
      const before = onScreen(camera, 0, 0, -3000)
      bendProjection(camera, 0.3, 0.2, PIVOT)
      const after = onScreen(camera, 0, 0, -3000)
      return { x: after.x - before.x, y: after.y - before.y }
    }
    const steered = makeCamera(100, -60)
    // The steering alone has already moved the far end off the middle.
    expect(Math.abs(onScreen(steered, 0, 0, -3000).x)).toBeGreaterThan(0.05)
    const [centered, aside] = [shiftAt(makeCamera()), shiftAt(steered)]
    expect(aside.x).toBeCloseTo(centered.x, 2)
    expect(aside.y).toBeCloseTo(centered.y, 2)
    expect(centered.x).toBeGreaterThan(0.25)
  })

  it('keeps the inverse in step, which three reads to unproject', () => {
    const camera = makeCamera()
    bendProjection(camera, 0.4, 0.1, PIVOT)
    const product = camera.projectionMatrix.clone().multiply(camera.projectionMatrixInverse)
    product.elements.forEach((value, index) => expect(value).toBeCloseTo(index % 5 === 0 ? 1 : 0, 6))
  })
})

/** Where the particles' shader puts a point: the projection, then TUNNEL_HOLD_GLSL, written out here since no GPU runs in a test. */
const drawn = (camera: THREE.PerspectiveCamera, x: number, y: number, z: number): { x: number; y: number } => {
  const view = new THREE.Vector4(x, y, z, 1).applyMatrix4(camera.matrixWorldInverse)
  const clip = view.applyMatrix4(camera.projectionMatrix)
  const { elements } = camera.projectionMatrix
  const held = (value: number, column: number, row: number): number => {
    const bend = (elements[12 + row] ?? 0) - column * clip.w
    return value - (bend * column >= 0 ? bend : 0)
  }
  return { x: held(clip.x, elements[8] ?? 0, 0) / clip.w, y: held(clip.y, elements[9] ?? 0, 1) / clip.w }
}

describe('what is nearer than the pivot', () => {
  const DEPTHS = [2, 50, 100, PIVOT - 1]

  it.each([[0.4, -0.3], [-0.4, 0.3], [0.5, 0], [0, -0.5]])('stays where it was, with the far end at %f, %f', (x, y) => {
    const camera = makeCamera(20, -10)
    const before = DEPTHS.map((depth) => drawn(camera, 40, -25, 500 - depth))
    new TunnelBend().apply(camera, x, y)
    DEPTHS.forEach((depth, index) => {
      const after = drawn(camera, 40, -25, 500 - depth)
      expect(after.x).toBeCloseTo(before[index]?.x ?? 9, 6)
      expect(after.y).toBeCloseTo(before[index]?.y ?? 9, 6)
    })
  })

  it('leaves what is past the pivot bent, joining up with what is held', () => {
    const camera = makeCamera()
    bendProjection(camera, 0.4, -0.3, PIVOT)
    ;[PIVOT + 1, 500, TUNNEL_FAR, 4000].forEach((depth) => {
      const bent = onScreen(camera, 30, 10, 500 - depth)
      expect(drawn(camera, 30, 10, 500 - depth).x).toBeCloseTo(bent.x, 6)
      expect(drawn(camera, 30, 10, 500 - depth).y).toBeCloseTo(bent.y, 6)
    })
  })

  it('changes nothing with no bend', () => {
    const camera = makeCamera(100, -60)
    DEPTHS.concat(1000).forEach((depth) => {
      const plain = onScreen(camera, 40, -25, 500 - depth)
      expect(drawn(camera, 40, -25, 500 - depth).x).toBeCloseTo(plain.x, 9)
      expect(drawn(camera, 40, -25, 500 - depth).y).toBeCloseTo(plain.y, 9)
    })
  })

  it('is taken out right after the position is projected', () => {
    const shader = { vertexShader: THREE.ShaderLib.points.vertexShader }
    holdNearTunnel(shader)
    expect(shader.vertexShader).toContain(`#include <project_vertex>${TUNNEL_HOLD_GLSL}`)
  })
})

describe('TunnelBend', () => {
  it('leaves the projection untouched while there is nothing to bend, so a look without Tunnel draws as before', () => {
    const camera = makeCamera()
    const built = camera.projectionMatrix.clone()
    const elements = camera.projectionMatrix.elements
    const bend = new TunnelBend()
    bend.apply(camera, 0, 0)
    bend.apply(camera, 0, 0)
    expect(camera.projectionMatrix.elements).toBe(elements)
    expect([...camera.projectionMatrix.elements]).toEqual([...built.elements])
  })

  it('puts the far end that shows through the fog on the spot, and leaves the particles at the pivot where they were', () => {
    const camera = makeCamera()
    const near = onScreen(camera, 40, -25, 500 - PIVOT)
    new TunnelBend().apply(camera, 0.4, -0.3)
    const far = onScreen(camera, 0, 0, 500 - TUNNEL_FAR)
    expect(far.x).toBeCloseTo(0.4, 6)
    expect(far.y).toBeCloseTo(-0.3, 6)
    const still = onScreen(camera, 40, -25, 500 - PIVOT)
    expect(still.x).toBeCloseTo(near.x, 6)
    expect(still.y).toBeCloseTo(near.y, 6)
  })

  it('keeps the pivot ahead of the camera and short of the far end at any Scale', () => {
    // The camera stands a third of the Scale from the middle: 33 at the smallest, 667 at the largest.
    ;[33, 500, 667, 5000].forEach((distance) => {
      expect(tunnelPivot(distance)).toBeGreaterThan(0)
      expect(tunnelPivot(distance)).toBeLessThanOrEqual(TUNNEL_FAR / 2)
    })
  })

  it('bends again after a resize has rebuilt the projection', () => {
    const camera = makeCamera()
    const bend = new TunnelBend()
    bend.apply(camera, 0.4, 0)
    camera.aspect = 4 / 3
    camera.updateProjectionMatrix()
    expect(onScreen(camera, 0, 0, 500 - TUNNEL_FAR).x).toBeCloseTo(0, 6)
    bend.apply(camera, 0.4, 0)
    expect(onScreen(camera, 0, 0, 500 - TUNNEL_FAR).x).toBeCloseTo(0.4, 6)
  })

  it('puts the projection back once the tunnel has eased back', () => {
    const camera = makeCamera()
    const built = camera.projectionMatrix.clone()
    const bend = new TunnelBend()
    bend.apply(camera, 0.4, -0.2)
    expect(camera.projectionMatrix.equals(built)).toBe(false)
    bend.apply(camera, 0, 0)
    expect(camera.projectionMatrix.equals(built)).toBe(true)
    expect(onScreen(camera, 30, 10, -800)).toEqual(onScreen(Object.assign(makeCamera(), {}), 30, 10, -800))
  })
})
