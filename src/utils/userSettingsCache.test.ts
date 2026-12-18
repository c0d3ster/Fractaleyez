import { DEFAULT_ENABLED_BANDS } from 'beatsense'
import { describe, expect, it } from 'vitest'

import { PARTICLE_CROSSFADE_DURATION_DEFAULT_MS } from '../config/visualizer.config'
import {
  clearSavedUserSettings,
  markUserSettingsDirty,
  mergeUserSettings,
  readDirtyUserSettings,
  readUserSettingsCache,
  updateUserSettingsCache,
  withLiveDefaults,
  writeUserSettingsCache,
} from './userSettingsCache'

type FakeStorage = Pick<Storage, 'getItem' | 'setItem'> & { data: Map<string, string> }

const makeStorage = (initial: Record<string, string> = {}): FakeStorage => {
  const data = new Map(Object.entries(initial))
  return {
    data,
    getItem: (key: string): string | null => data.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      data.set(key, value)
    },
  }
}

const throwing: Pick<Storage, 'getItem' | 'setItem'> = {
  getItem: (): string | null => {
    throw new Error('blocked')
  },
  setItem: (): void => {
    throw new Error('blocked')
  },
}

const LOGO = 'https://cdn.example.com/logo.png'
const BANDS = [true, true, false, false, true]
const SETTINGS = { crossfadeDurationMs: 1200, logoParticle: LOGO, hud: { enabledFreqBands: BANDS } }

describe('user settings cache', () => {
  it('reads back what was written, for that user only', () => {
    const storage = makeStorage()
    writeUserSettingsCache('user_a', SETTINGS, storage)
    expect(storage.data.has('userSettings:user_a')).toBe(true)
    expect(readUserSettingsCache('user_a', storage)).toEqual(SETTINGS)
    expect(readUserSettingsCache('user_b', storage)).toBeNull()
  })

  it('keeps only the cached fields', () => {
    const storage = makeStorage()
    writeUserSettingsCache('user_a', { ...SETTINGS, quality: 'ultra', skipRedZoneWarning: true }, storage)
    expect(readUserSettingsCache('user_a', storage)).toEqual(SETTINGS)
  })

  it('replaces the whole copy on a write, so a setting the server no longer has is dropped', () => {
    const storage = makeStorage()
    writeUserSettingsCache('user_a', SETTINGS, storage)
    writeUserSettingsCache('user_a', { crossfadeDurationMs: 0 }, storage)
    expect(readUserSettingsCache('user_a', storage)).toEqual({ crossfadeDurationMs: 0 })
  })

  it('writes an edit over the cached copy, or starts one', () => {
    const storage = makeStorage()
    updateUserSettingsCache('user_a', { crossfadeDurationMs: 300 }, storage)
    updateUserSettingsCache('user_a', { hud: { enabledFreqBands: BANDS } }, storage)
    updateUserSettingsCache('user_a', { crossfadeDurationMs: 400 }, storage)
    expect(readUserSettingsCache('user_a', storage)).toEqual({ crossfadeDurationMs: 400, hud: { enabledFreqBands: BANDS } })
  })

  it.each(['not json', 'null', '[]', '"text"', '{}'])('ignores a corrupt copy: %s', (raw) => {
    expect(readUserSettingsCache('user_a', makeStorage({ 'userSettings:user_a': raw }))).toBeNull()
  })

  it.each([
    ['crossfadeDurationMs', { crossfadeDurationMs: '1200' }],
    ['enabledFreqBands of the wrong length', { hud: { enabledFreqBands: [true] } }],
    ['enabledFreqBands of the wrong type', { hud: { enabledFreqBands: [1, 0, 0, 1, 0] } }],
    ['hud', { hud: 'on' }],
    ['logoParticle type', { logoParticle: 5 }],
    ['data: logoParticle', { logoParticle: 'data:image/png;base64,AAAA' }],
    ['blob: logoParticle', { logoParticle: 'blob:https://example.com/1' }],
  ])('drops an invalid %s and keeps the valid fields', (_name, invalid) => {
    const storage = makeStorage({ 'userSettings:user_a': JSON.stringify({ ...SETTINGS, ...invalid }) })
    const [field] = Object.keys(invalid)
    const expected = Object.fromEntries(Object.entries(SETTINGS).filter(([key]) => key !== field))
    expect(readUserSettingsCache('user_a', storage)).toEqual(expected)
  })

  it('never stores a data: logo', () => {
    const storage = makeStorage()
    writeUserSettingsCache('user_a', { logoParticle: 'data:image/png;base64,AAAA' }, storage)
    expect(storage.data.get('userSettings:user_a')).toBe('{}')
  })

  it('works with no storage or blocked storage', () => {
    expect(readUserSettingsCache('user_a', undefined)).toBeNull()
    expect(readUserSettingsCache('user_a', throwing)).toBeNull()
    expect(() => writeUserSettingsCache('user_a', SETTINGS, throwing)).not.toThrow()
    expect(() => updateUserSettingsCache('user_a', SETTINGS, throwing)).not.toThrow()
  })
})

describe('mergeUserSettings', () => {
  it('keeps untouched fields, and the hud when the patch has none', () => {
    expect(mergeUserSettings(SETTINGS, { crossfadeDurationMs: 5 })).toEqual({ ...SETTINGS, crossfadeDurationMs: 5 })
    expect(mergeUserSettings(null, { quality: 'saver' })).toEqual({ quality: 'saver' })
  })
})

describe('withLiveDefaults', () => {
  it('fills in what is not set, or not valid', () => {
    const defaults = { crossfadeDurationMs: PARTICLE_CROSSFADE_DURATION_DEFAULT_MS, hud: { enabledFreqBands: DEFAULT_ENABLED_BANDS } }
    expect(withLiveDefaults({})).toEqual(defaults)
    expect(withLiveDefaults({ hud: { enabledFreqBands: [true] } })).toEqual(defaults)
    expect(withLiveDefaults({}).hud?.enabledFreqBands).not.toBe(DEFAULT_ENABLED_BANDS)
  })

  it('leaves set values alone', () => {
    expect(withLiveDefaults({ ...SETTINGS, crossfadeDurationMs: 0 })).toEqual({ ...SETTINGS, crossfadeDurationMs: 0 })
  })
})

describe('unsaved settings edits', () => {
  it('keeps edits apart, merged, and survives the cache being replaced by the server copy', () => {
    const storage = makeStorage()
    markUserSettingsDirty('user_a', { crossfadeDurationMs: 300 }, storage)
    markUserSettingsDirty('user_a', { hud: { enabledFreqBands: BANDS } }, storage)
    writeUserSettingsCache('user_a', { crossfadeDurationMs: 1000 }, storage)
    expect(readDirtyUserSettings('user_a', storage)).toEqual({ crossfadeDurationMs: 300, hud: { enabledFreqBands: BANDS } })
    expect(readDirtyUserSettings('user_b', storage)).toEqual({})
  })

  it('clears what a successful save covered and keeps fields edited since', () => {
    const storage = makeStorage()
    markUserSettingsDirty('user_a', { crossfadeDurationMs: 300, logoParticle: LOGO }, storage)
    markUserSettingsDirty('user_a', { crossfadeDurationMs: 500 }, storage)
    clearSavedUserSettings('user_a', { crossfadeDurationMs: 300, logoParticle: LOGO }, storage)
    expect(readDirtyUserSettings('user_a', storage)).toEqual({ crossfadeDurationMs: 500 })
    clearSavedUserSettings('user_a', { crossfadeDurationMs: 500 }, storage)
    expect(readDirtyUserSettings('user_a', storage)).toEqual({})
  })

  it('drops invalid fields and tolerates corrupt or blocked storage', () => {
    expect(readDirtyUserSettings('user_a', makeStorage({ 'userSettingsDirty:user_a': '{nope' }))).toEqual({})
    expect(readDirtyUserSettings('user_a', makeStorage({ 'userSettingsDirty:user_a': '{"logoParticle":"data:x","crossfadeDurationMs":5}' }))).toEqual({
      crossfadeDurationMs: 5,
    })
    expect(readDirtyUserSettings('user_a', throwing)).toEqual({})
    expect(() => markUserSettingsDirty('user_a', SETTINGS, throwing)).not.toThrow()
    expect(() => clearSavedUserSettings('user_a', SETTINGS, throwing)).not.toThrow()
  })
})
