import * as THREE from 'three'

import { getResolvedSpriteUrl } from '../../utils/spriteCache'
import { acquireSpriteTexture, releaseSpriteTexture } from '../../utils/textureCache'

let prefetched: THREE.Texture | null = null

/**
 * Starts the logo's texture loading as the bundle runs (its image is preloaded in index.html), so it has loaded by the time the pipeline
 * is built: the logo then traces its sides and compiles there, before the first frame, instead of a few frames later.
 */
export const prefetchLogo = (sprite: string): void => {
  prefetched = acquireSpriteTexture(getResolvedSpriteUrl(sprite))
}

/** Lets go of the prefetch's hold on the texture once the logo layer holds it (or uses another image). */
export const releasePrefetchedLogo = (): void => {
  if (prefetched) releaseSpriteTexture(prefetched)
  prefetched = null
}
