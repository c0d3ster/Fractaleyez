import * as THREE from 'three'

/**
 * Where the tunnel bends, as a share of how far the camera stands from the middle of the scene: what is that far ahead stays where it is.
 * The nearest level of particles passes through that depth, so the ones up close stay about where they are. A first guess, not yet
 * tuned on a real person.
 */
export const TUNNEL_PIVOT = 0.5

/**
 * Bends what a camera sees toward (`x`, `y`) on the screen, in -1..1 with y up: the far end goes there, and what is `pivot` ahead of the
 * camera does not move. `shiftProjection` (logo-projection.ts) moves every depth alike, so this adds the term that cancels it at the
 * pivot: the shift at a depth is the full one times `1 - pivot / depth`. Nothing is turned or moved, so it adds to wherever the camera
 * is steered. Set absolutely, and a resize rebuilds the projection, so it is set again every frame.
 */
export const bendProjection = (camera: THREE.PerspectiveCamera, x: number, y: number, pivot: number): void => {
  const { elements } = camera.projectionMatrix
  // Clip x gains x times (clip w - pivot): clip w is the depth, so dividing by it leaves x at the far end and nothing at the pivot.
  elements[8] = -x
  elements[9] = -y
  elements[12] = -x * pivot
  elements[13] = -y * pivot
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
}

/**
 * Keeps the far end of the Orbit tunnel where Tunnel wants it. While there is nothing to bend the camera's projection is left exactly as
 * it was built, so a look without Tunnel draws as it always did.
 */
export class TunnelBend {
  private isBent = false

  /** Once per drawn frame, before Orbit draws. `x` and `y` are where the far end goes, from the middle of the screen. */
  apply = (camera: THREE.PerspectiveCamera, x: number, y: number): void => {
    const isWanted = x !== 0 || y !== 0
    if (!isWanted && !this.isBent) return
    bendProjection(camera, isWanted ? x : 0, isWanted ? y : 0, TUNNEL_PIVOT * camera.position.z)
    this.isBent = isWanted
  }
}
