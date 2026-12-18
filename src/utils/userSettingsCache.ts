import { DEFAULT_ENABLED_BANDS, isValidBandSelection } from 'beatsense'

import type { UserSettings } from '../config/userSettings.config'
import { PARTICLE_CROSSFADE_DURATION_DEFAULT_MS } from '../config/visualizer.config'

/**
 * The last known `/api/me` settings, kept in localStorage per user so a reload with the API unreachable still has them. The key holds
 * the Clerk id, so one user's copy is never read for another, and signed out nothing is read at all.
 */
export type CachedUserSettings = Pick<UserSettings, 'crossfadeDurationMs' | 'logoParticle' | 'hud'>

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

const cacheKey = (userId: string): string => `userSettings:${userId}`
// Edits not yet confirmed by a successful PATCH, kept apart so /api/me replacing the cached copy cannot lose them.
const dirtyKey = (userId: string): string => `userSettingsDirty:${userId}`

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// Only http(s): a data: URL would fill the storage quota, and a blob: URL is dead after a reload.
const isRemoteUrl = (value: unknown): value is string => typeof value === 'string' && /^https?:\/\//.test(value)

/** Keeps the cached fields that are valid, so one bad field does not cost the others. Used on the way in and on the way out. */
const toCachedUserSettings = (value: Record<string, unknown>): CachedUserSettings => {
  const { crossfadeDurationMs, logoParticle, hud } = value
  const bands = isRecord(hud) ? hud.enabledFreqBands : undefined
  return {
    ...(typeof crossfadeDurationMs === 'number' && Number.isFinite(crossfadeDurationMs) && { crossfadeDurationMs }),
    ...(isRemoteUrl(logoParticle) && { logoParticle }),
    ...(isValidBandSelection(bands) && { hud: { enabledFreqBands: bands } }),
  }
}

// Storage can throw on access (disabled, private window), so even looking it up is guarded.
const defaultStorage = (): StorageLike | undefined => {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

/** The user's cached settings, or null when there are none, they are corrupt, or storage is blocked. */
export const readUserSettingsCache = (userId: string, storage: StorageLike | undefined = defaultStorage()): CachedUserSettings | null => {
  try {
    const raw = storage?.getItem(cacheKey(userId))
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return null
    const settings = toCachedUserSettings(parsed)
    return Object.keys(settings).length > 0 ? settings : null
  } catch {
    return null
  }
}

/** Replaces the user's cached settings. */
export const writeUserSettingsCache = (
  userId: string,
  settings: UserSettings,
  storage: StorageLike | undefined = defaultStorage(),
): void => {
  try {
    storage?.setItem(cacheKey(userId), JSON.stringify(toCachedUserSettings(settings)))
  } catch {
    // quota or disabled storage: the settings still apply, they just are not kept
  }
}

const readPatch = (key: string, storage: StorageLike | undefined): CachedUserSettings => {
  try {
    const raw = storage?.getItem(key)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    return isRecord(parsed) ? toCachedUserSettings(parsed) : {}
  } catch {
    return {}
  }
}

/** The edits that have not been saved to the server yet (empty when none, corrupt, or storage is blocked). */
export const readDirtyUserSettings = (userId: string, storage: StorageLike | undefined = defaultStorage()): CachedUserSettings =>
  readPatch(dirtyKey(userId), storage)

const writeDirty = (userId: string, patch: CachedUserSettings, storage: StorageLike | undefined): void => {
  try {
    storage?.setItem(dirtyKey(userId), JSON.stringify(patch))
  } catch {
    // quota or disabled storage: the edit still applies, it just is not kept
  }
}

/** Records an edit as unsaved, merged over the ones already waiting. */
export const markUserSettingsDirty = (
  userId: string,
  patch: Partial<UserSettings>,
  storage: StorageLike | undefined = defaultStorage(),
): void => {
  const { hud, ...rest } = patch
  const next = mergeUserSettings(readDirtyUserSettings(userId, storage), { ...rest, ...(hud && { hud }) })
  writeDirty(userId, toCachedUserSettings(next), storage)
}

/**
 * Drops the edits a successful PATCH saved. A field edited again since the PATCH was built (its value differs from `saved`) stays
 * dirty, so the newer edit is not lost.
 */
export const clearSavedUserSettings = (
  userId: string,
  saved: Partial<UserSettings>,
  storage: StorageLike | undefined = defaultStorage(),
): void => {
  const dirty = readDirtyUserSettings(userId, storage)
  const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
  const { crossfadeDurationMs, logoParticle, hud, ...rest } = dirty
  const remaining: CachedUserSettings = {
    ...rest,
    ...(crossfadeDurationMs !== undefined && !same(crossfadeDurationMs, saved.crossfadeDurationMs) && { crossfadeDurationMs }),
    ...(logoParticle !== undefined && !same(logoParticle, saved.logoParticle) && { logoParticle }),
    ...(hud && !same(hud.enabledFreqBands, saved.hud?.enabledFreqBands) && { hud }),
  }
  writeDirty(userId, remaining, storage)
}

/** A settings patch over what is already set; `hud` merges field by field. */
export const mergeUserSettings = (settings: UserSettings | null, patch: Partial<UserSettings>): UserSettings => ({
  ...settings,
  ...patch,
  hud: patch.hud ? { ...settings?.hud, ...patch.hud } : settings?.hud,
})

/** Writes an edit through to the user's cache, keeping the fields it does not touch. */
export const updateUserSettingsCache = (
  userId: string,
  patch: Partial<UserSettings>,
  storage: StorageLike | undefined = defaultStorage(),
): void => writeUserSettingsCache(userId, mergeUserSettings(readUserSettingsCache(userId, storage), patch), storage)

/** The settings that live outside React, with the default for each one not set, so applying them leaves nothing from another user behind. */
export const withLiveDefaults = (settings: UserSettings): UserSettings => ({
  ...settings,
  crossfadeDurationMs: settings.crossfadeDurationMs ?? PARTICLE_CROSSFADE_DURATION_DEFAULT_MS,
  hud: {
    ...settings.hud,
    enabledFreqBands: isValidBandSelection(settings.hud?.enabledFreqBands) ? settings.hud.enabledFreqBands : [...DEFAULT_ENABLED_BANDS],
  },
})
