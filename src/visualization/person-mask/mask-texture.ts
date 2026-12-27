import * as THREE from 'three'

import type { Mask } from './masks'

/** Puts a mask in the texture, or in a new one when there is none yet or its size changed. */
export const putMask = (texture: THREE.DataTexture | null, { data, width, height }: Mask): THREE.DataTexture => {
  const isSameSize = texture?.image.width === width && texture.image.height === height
  if (!isSameSize) texture?.dispose()
  const target = texture && isSameSize ? texture : new THREE.DataTexture(data, width, height, THREE.RedFormat)
  target.minFilter = THREE.LinearFilter
  target.magFilter = THREE.LinearFilter
  target.image.data = data
  target.needsUpdate = true
  return target
}
