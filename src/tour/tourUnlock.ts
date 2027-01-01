import { useSyncExternalStore } from 'react'

type Listener = () => void

/**
 * Whether a tour has the premium options open: every Type, people effect and logo outline effect, and the Shape pad's Manual. Premium packs
 * stay locked. A store outside React, like `previewLock`, because the tour sets it and the pickers and locks in the sidebar, the pop-out and
 * the phone's pages read it. Only in memory: a tour that goes on after a
 * reload sets it again.
 */
export class TourUnlock {
  private unlocked = false
  private readonly listeners = new Set<Listener>()

  isUnlocked = (): boolean => this.unlocked

  set = (unlocked: boolean): void => {
    if (unlocked === this.unlocked) return
    this.unlocked = unlocked
    ;[...this.listeners].forEach((listener) => listener())
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
}

export const tourUnlock = new TourUnlock()

export const useTourUnlocked = (): boolean => useSyncExternalStore(tourUnlock.subscribe, tourUnlock.isUnlocked)
