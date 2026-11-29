import * as THREE from 'three'

/**
 * Moves what the camera sees straight ahead to (`x`, `y`) on the screen, in -1..1 with y up, without turning anything: an off-axis
 * frustum. Set absolutely each frame, so a resize (which rebuilds the projection) is picked up on the next one.
 */
export const shiftProjection = (camera: THREE.PerspectiveCamera, x: number, y: number): void => {
  const { elements } = camera.projectionMatrix
  // Clip x and y gain the shift times clip w (-view z), so every depth on the camera's axis lands on the same spot.
  elements[8] = -x
  elements[9] = -y
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
}
