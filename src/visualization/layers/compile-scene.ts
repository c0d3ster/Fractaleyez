import * as THREE from 'three'

/**
 * Compiles every program `scene` draws through `camera` without holding up a frame: three's compileAsync starts each compile and link, the
 * browser runs them off the main thread (KHR_parallel_shader_compile), and the promise resolves once all are linked, so the first draw
 * finds them ready. Hidden objects compile too (the logo before its image shows, a crossfade's incoming quad), since they draw later.
 */
export const compileScene = (renderer: THREE.WebGLRenderer, scene: THREE.Object3D, camera: THREE.Camera): Promise<void> => {
  const hidden: THREE.Object3D[] = []
  scene.traverse((object) => {
    if (object.visible) return
    hidden.push(object)
    object.visible = true
  })
  try {
    return renderer.compileAsync(scene, camera).then(() => undefined)
  } finally {
    // compileAsync walks the scene before it returns, so the objects can be hidden again at once.
    hidden.forEach((object) => {
      object.visible = false
    })
  }
}
