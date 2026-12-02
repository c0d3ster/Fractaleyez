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

/** How long a compile may take before the layer or pass goes ahead anyway; its first draw then compiles synchronously. */
export const COMPILE_TIMEOUT_MS = 3000

/** Resolves when `compile` settles or after `ms`, whichever is first (a compile that never settles must not hold a layer back); a rejection passes through. */
export const compileWithin = (compile: Promise<void>, ms = COMPILE_TIMEOUT_MS): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, ms)
    compile.then(
      () => {
        window.clearTimeout(timer)
        resolve()
      },
      (error: unknown) => {
        window.clearTimeout(timer)
        reject(error)
      },
    )
  })
