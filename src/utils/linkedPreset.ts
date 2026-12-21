import { ApiPreset, isApiPreset } from './presetListCache'
import { parsePresetLink } from './presetLink'

/**
 * Asks the server which preset a shared link names, once, for startup (ConfigProvider asks again, with retries, if this fails). For one the viewer's lists don't have: another user's preset opens from its link but
 * is never listed. Null when the link names nothing the viewer can open this way.
 */
export const fetchLinkedPreset = async (value: string, signal?: AbortSignal): Promise<ApiPreset | null> => {
  const link = parsePresetLink(value)
  if (!link) return null
  const response = await fetch(`/api/presetLink?pack=${encodeURIComponent(link.packSlug)}&preset=${encodeURIComponent(link.presetSlug)}`, { signal })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`/api/presetLink answered ${response.status}`)
  const body: unknown = await response.json()
  return isApiPreset(body) ? body : null
}
