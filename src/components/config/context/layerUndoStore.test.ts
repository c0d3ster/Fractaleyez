import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { configDefaults } from '../../../config/configDefaults'
import { RemovedLayer } from '../../../config/layerStack'
import { LAYER_UNDO_MS, LayerUndoStore } from './layerUndoStore'

const removed = (id: 'logo' | 'orbit'): RemovedLayer => ({ id, index: 0, meta: configDefaults.layers.meta[id] })

describe('LayerUndoStore', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('keeps a removed layer for a while, then drops it and says so', () => {
    const store = new LayerUndoStore()
    const listener = vi.fn()
    store.subscribe(listener)
    store.offer(removed('logo'))
    vi.advanceTimersByTime(LAYER_UNDO_MS - 1)
    expect(store.get()?.id).toBe('logo')
    vi.advanceTimersByTime(1)
    expect(store.get()).toBeNull()
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('replaces it with a second removal, which gets its full time', () => {
    const store = new LayerUndoStore()
    store.offer(removed('logo'))
    vi.advanceTimersByTime(LAYER_UNDO_MS - 1000)
    store.offer(removed('orbit'))
    vi.advanceTimersByTime(LAYER_UNDO_MS - 1)
    expect(store.get()?.id).toBe('orbit')
    vi.advanceTimersByTime(1)
    expect(store.get()).toBeNull()
  })

  it('hands it over once', () => {
    const store = new LayerUndoStore()
    store.offer(removed('logo'))
    expect(store.take()?.id).toBe('logo')
    expect(store.take()).toBeNull()
  })
})
