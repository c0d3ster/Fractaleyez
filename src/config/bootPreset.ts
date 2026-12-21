import { AppConfig, configDefaults } from './configDefaults'
import { PresetStart, readPreset } from './loadedPreset'
import { isCurrent, readCachedPresetBody, writeCachedPresetBody } from '../utils/presetBodyCache'
import { isApiPack, isApiPreset } from '../utils/presetListCache'
import { fetchLinkedPreset } from '../utils/linkedPreset'
import { PRESET_LINK_PARAM, resolvePresetLink } from '../utils/presetLink'
import { USER_REFERENCE } from '../utils/userReference'

/** A shared link's preset, read before the UI exists so the first frame is already that preset. */
export type BootPreset = {
  id: string
  /** Where the view starts, which the live config does not keep (applied with applyPresetStart). */
  start: PresetStart
  config: AppConfig
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const getJson = async (url: string, signal: AbortSignal | undefined): Promise<unknown> => {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  const body: unknown = await response.json()
  return body
}

const getList = async <T, >(url: string, isItem: (value: unknown) => value is T, signal: AbortSignal | undefined): Promise<T[]> => {
  const body = await getJson(url, signal)
  return Array.isArray(body) ? body.filter(isItem) : []
}

/** The preset's stored config: the cached copy while the list says it is current, else fetched (and cached for the UI). */
const storedConfigOf = async (id: string, updatedAt: string | null | undefined, signal: AbortSignal | undefined): Promise<Record<string, unknown> | null> => {
  const cached = readCachedPresetBody(id)
  if (cached && isCurrent(cached, updatedAt)) return cached.config
  const body = await getJson(`/api/preset?id=${encodeURIComponent(id)}`, signal)
  if (!isRecord(body) || !isRecord(body.config)) return null
  writeCachedPresetBody(id, { config: body.config, updatedAt: typeof body.updatedAt === 'string' ? body.updatedAt : null })
  return body.config
}

const usesUserReference = (config: AppConfig): boolean =>
  config.particle.sprites.value.includes(USER_REFERENCE) || config.logo.sprite.value.includes(USER_REFERENCE)

/**
 * The preset a shared link (`?preset=<pack slug>/<preset name>`) names, ready to boot on. Read signed out, since sign-in has not loaded
 * yet: a preset only a signed-in viewer can open (a premium pack, an `@user` sprite that is theirs) is null here, and ConfigProvider
 * loads it as before once the lists and the viewer are known. Null too with no link, or one that names nothing.
 */
export const loadBootPreset = async (search: string, signal?: AbortSignal): Promise<BootPreset | null> => {
  const value = new URLSearchParams(search).get(PRESET_LINK_PARAM)
  if (!value) return null
  const [presets, packs] = await Promise.all([
    getList('/api/presets', isApiPreset, signal),
    getList('/api/packs', isApiPack, signal),
  ])
  // Another user's preset is in no list, so the server is asked for it.
  const preset = resolvePresetLink(value, presets.map((p) => ({ ...p, label: p.name })), packs) ?? await fetchLinkedPreset(value, signal)
  if (!preset?.id) return null
  const stored = await storedConfigOf(preset.id, preset.updatedAt, signal)
  if (!stored) return null
  const { config, start } = readPreset(stored, configDefaults)
  return usesUserReference(config) ? null : { id: preset.id, start, config }
}

/** Whether the address is a shared preset link, so startup waits (briefly) for its preset. */
export const hasPresetLink = (search: string): boolean => new URLSearchParams(search).has(PRESET_LINK_PARAM)
