import * as THREE from 'three'

/**
 * Where the tunnel bends, as a share of how far the camera stands from the middle of the scene: what is that far ahead stays where it is,
 * so the particles up close stay about where they are. A first guess, not yet tuned on a real person.
 */
export const TUNNEL_PIVOT = 0.3
/**
 * How far ahead the far end of the tunnel is, as it is seen: the Orbit's fog leaves under a tenth of a particle past here, so this depth,
 * not the vanishing point behind the fog, is what goes to the spot.
 */
export const TUNNEL_FAR = 1200

/** Where the tunnel bends for a camera this far from the middle of the scene, in the scene's units. Never past half the way to the far end. */
export const tunnelPivot = (cameraDistance: number): number => Math.min(TUNNEL_PIVOT * cameraDistance, TUNNEL_FAR / 2)

/**
 * Bends what a camera sees toward (`x`, `y`) on the screen, in -1..1 with y up: the far end goes there, and what is `pivot` ahead of the
 * camera does not move. `shiftProjection` (logo-projection.ts) moves every depth alike, so this adds the term that cancels it at the
 * pivot: the shift at a depth is the full one times `1 - pivot / depth`, which TUNNEL_HOLD_GLSL stops at 0. Nothing is turned or moved, so it adds to wherever the camera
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
 * Holds what is nearer than the pivot where it was. There the bend of `bendProjection` turns the other way and grows without limit, so the
 * particles up close would swing across the screen. A matrix cannot stop at a depth, so the particles' shader takes it out again: the bend
 * is read back from the projection itself (bent: `[2].xy` is minus the spot, `[3].xy` that times the pivot), and it is removed where it
 * points away from the spot. With nothing bent both are 0 and nothing changes.
 */
export const TUNNEL_HOLD_GLSL = /* glsl */ `
  vec2 tunnelBend = projectionMatrix[3].xy - projectionMatrix[2].xy * gl_Position.w;
  gl_Position.xy -= tunnelBend * step(vec2(0.0), tunnelBend * projectionMatrix[2].xy);
`

/** Adds TUNNEL_HOLD_GLSL to a built-in material, for its `onBeforeCompile`. */
export const holdNearTunnel = (shader: { vertexShader: string }): void => {
  shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>${TUNNEL_HOLD_GLSL}`)
}

/**
 * Keeps the far end of the Orbit tunnel where Tunnel wants it. While there is nothing to bend the camera's projection is left exactly as
 * it was built, so a look without Tunnel draws as it always did.
 */
export class TunnelBend {
  private isBent = false

  /** Once per drawn frame, before Orbit draws. `x` and `y` are where the far end that shows (TUNNEL_FAR) goes, from the middle of the screen. */
  apply = (camera: THREE.PerspectiveCamera, x: number, y: number): void => {
    const isWanted = x !== 0 || y !== 0
    if (!isWanted && !this.isBent) return
    const pivot = tunnelPivot(camera.position.z)
    // The bend grows with depth and is only complete at the vanishing point, so it is set a little further for the far end that shows.
    const reach = 1 / (1 - pivot / TUNNEL_FAR)
    bendProjection(camera, isWanted ? x * reach : 0, isWanted ? y * reach : 0, pivot)
    this.isBent = isWanted
  }
}
