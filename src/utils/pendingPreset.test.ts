import { describe, expect, it, vi } from 'vitest'

import { isSigningUp, parsePendingPreset, PENDING_PRESET_KEY, type PendingPreset, PendingPresetStore, SIGN_UP_WINDOW_MS } from './pendingPreset'

class MemoryStorage {
  readonly items = new Map<string, string>()
  getItem = (key: string): string | null => this.items.get(key) ?? null
  setItem = (key: string, value: string): void => {
    this.items.set(key, value)
  }
  removeItem = (key: string): void => {
    this.items.delete(key)
  }
}

const blocked = (): never => {
  throw new Error('blocked')
}
const throwing = { getItem: blocked, setItem: blocked, removeItem: blocked }

const pending: PendingPreset = { keptAt: 100, name: 'My visual', config: { orbit: { kind: 1 } }, tourSave: true, hasLogo: false }

describe('parsePendingPreset', () => {
  it('reads back what was kept', () => {
    const full: PendingPreset = { ...pending, hasLogo: true, sourcePresetId: 'p1', signUpAt: 5, wantsPlans: true, bowsOut: true, isAccountTracked: true }
    expect(parsePendingPreset(JSON.stringify(full))).toEqual(full)
    expect(parsePendingPreset(JSON.stringify(pending))).toEqual(pending)
  })

  it('takes nothing that is missing, malformed or not from the tour', () => {
    const wrong = [null, '', '{not json', 'null', '[]', ...[{ name: '' }, { name: 3 }, { config: [] }, { keptAt: 'x' }, { tourSave: false }].map((change) => JSON.stringify({ ...pending, ...change }))]
    wrong.forEach((raw) => expect(parsePendingPreset(raw)).toBeNull())
  })
})

describe('isSigningUp', () => {
  it('holds for a while after the visitor went to sign up', () => {
    expect(isSigningUp(pending, 100)).toBe(false)
    expect(isSigningUp({ ...pending, signUpAt: 100 }, 100 + SIGN_UP_WINDOW_MS - 1)).toBe(true)
    expect(isSigningUp({ ...pending, signUpAt: 100 }, 100 + SIGN_UP_WINDOW_MS)).toBe(false)
  })
})

describe('PendingPresetStore', () => {
  it('is there after a reload and in another tab, until it is cleared', () => {
    const storage = new MemoryStorage()
    new PendingPresetStore(storage).write(pending)
    const store = new PendingPresetStore(storage)
    expect(store.read()).toEqual(pending)
    expect(store.read()).toBe(store.read())
    new PendingPresetStore(storage).clear(pending.keptAt)
    expect(store.read()).toBeNull()
    expect(storage.items.has(PENDING_PRESET_KEY)).toBe(false)
  })

  it('leaves a later one alone', () => {
    const store = new PendingPresetStore(new MemoryStorage())
    const later = { ...pending, keptAt: 200, name: 'Later' }
    store.write(later)
    store.update(pending.keptAt, { name: 'Changed' })
    store.clear(pending.keptAt)
    expect(store.read()).toEqual(later)
    store.update(later.keptAt, { name: 'Changed' })
    expect(store.read()?.name).toBe('Changed')
  })

  it('lasts as long as the page where storage is missing or blocked', () => {
    [null, throwing].forEach((storage) => {
      const store = new PendingPresetStore(storage)
      expect(store.read()).toBeNull()
      store.write(pending)
      expect(store.read()).toEqual(pending)
      store.clear(pending.keptAt)
      expect(store.read()).toBeNull()
    })
  })

  it('tells when it changes', () => {
    const store = new PendingPresetStore(new MemoryStorage())
    const listener = vi.fn()
    const stop = store.subscribe(listener)
    store.write(pending)
    store.clear(pending.keptAt)
    expect(listener).toHaveBeenCalledTimes(2)
    stop()
    store.write(pending)
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
