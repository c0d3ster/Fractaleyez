// Keeps R2-hosted particle sprites available with zero network access (live shows may have
// none). Uses the browser's persistent Cache Storage API directly — no service worker needed,
// pages can read/write named caches on their own. Resolution is synchronous at the point of use
// (`getResolvedSpriteUrl`) because THREE.TextureLoader is called from a synchronous code path;
// `warmSpriteCache` runs ahead of time (on boot, and whenever the active sprite list changes) to
// populate the in-memory map that lookup reads from.
const CACHE_NAME = 'fractaleyez-particle-sprites-v1'

const resolvedUrls = new Map<string, string>()

// Outlives eviction: the viewer's logo, which has to be in Cache Storage for the next boot even while no sprite list uses it.
let keptUrl: string | null = null

/** Keeps one sprite (the viewer's logo) through eviction, in place of the one kept before. Warm it separately. */
export const keepSprite = (url: string | null): void => {
  keptUrl = url
}

const isRemoteUrl = (url: string): boolean => url.startsWith('http://') || url.startsWith('https://')

const cachesAvailable = (): boolean => typeof caches !== 'undefined'

const resolveOne = async (url: string): Promise<void> => {
  if (!isRemoteUrl(url) || resolvedUrls.has(url)) return
  if (!cachesAvailable()) return

  try {
    const cache = await caches.open(CACHE_NAME)
    let response = await cache.match(url)
    if (!response) {
      // 'reload' skips the browser's HTTP cache: R2 sprites are cached for a year, and a copy stored by a plain <img> (no CORS
      // headers) makes this CORS fetch fail, as does THREE's texture load after it. The fresh response also replaces that entry.
      response = await fetch(url, { cache: 'reload' })
      if (!response.ok) return
      await cache.put(url, response.clone())
    }
    const blob = await response.blob()
    resolvedUrls.set(url, URL.createObjectURL(blob))
  } catch {
    // Offline and not yet cached — nothing to do; getResolvedSpriteUrl falls back to `url`.
  }
}

/**
 * Drops resolved entries no longer referenced by the active sprite list: revokes their blob:
 * URLs and removes them from Cache Storage, so switching sprite sets over a long-running session
 * (a live show) doesn't leak object URLs or grow the cache without bound.
 */
const evictStale = async (activeUrls: string[]): Promise<void> => {
  const active = new Set(keptUrl ? [...activeUrls, keptUrl] : activeUrls)
  const stale = [...resolvedUrls.keys()].filter((url) => !active.has(url))
  if (stale.length === 0) return

  const cache = cachesAvailable() ? await caches.open(CACHE_NAME).catch(() => null) : null
  for (const url of stale) {
    // keepSprite may have run while the cache opened: a kept URL stays resolved and stored.
    if (url === keptUrl) continue
    const blobUrl = resolvedUrls.get(url)
    if (blobUrl) URL.revokeObjectURL(blobUrl)
    resolvedUrls.delete(url)
    await cache?.delete(url).catch(() => false)
  }
}

/** Best-effort: warms the resolved-URL map for the given sprite URLs and evicts stale entries unless `evict` is false. Never throws. */
export const warmSpriteCache = async (urls: string[], { evict = true }: { evict?: boolean } = {}): Promise<void> => {
  const unique = [...new Set(urls)].filter(isRemoteUrl)
  await Promise.all(unique.map(resolveOne))
  if (evict) await evictStale(unique)
}

/** Synchronous lookup for use in the (sync) texture-loading path. Falls back to the original URL. */
export const getResolvedSpriteUrl = (url: string): string => {
  return resolvedUrls.get(url) ?? url
}
