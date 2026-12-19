import { useSyncExternalStore } from 'react'

import type { RemovedLayer } from '../../../config/layerStack'

type Listener = () => void

/** How long a removed layer can be put back. */
export const LAYER_UNDO_MS = 6000

/**
 * The last layer taken out of the stack, for as long as its Undo shows. A second removal replaces the first and starts the time over.
 * One store for the page, so every surface that removes layers shares the same Undo (the pop-out window is rendered by the same React).
 */
export class LayerUndoStore {
  private current: RemovedLayer | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private readonly listeners = new Set<Listener>()

  get = (): RemovedLayer | null => this.current

  offer = (removed: RemovedLayer): void => {
    this.set(removed)
    this.timer = setTimeout(this.clear, LAYER_UNDO_MS)
  }

  clear = (): void => this.set(null)

  /** Hands over the removed layer and ends its Undo. */
  take = (): RemovedLayer | null => {
    const removed = this.current
    this.clear()
    return removed
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private set(next: RemovedLayer | null): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    if (next === this.current) return
    this.current = next
    ;[...this.listeners].forEach((listener) => listener())
  }
}

export const layerUndoStore = new LayerUndoStore()

export const useRemovedLayer = (): RemovedLayer | null => useSyncExternalStore(layerUndoStore.subscribe, layerUndoStore.get)
