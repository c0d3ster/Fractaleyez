import { useSyncExternalStore } from 'react'
import type { OptionGroup } from '../../config/freeOptions.config'
import { PREMIUM_OPTION_PREVIEW_MESSAGE, PREMIUM_PREVIEW_MESSAGE } from '../../config/plans.config'

type Listener = () => void

/**
 * Whether a premium preview is running, so the config controls can lock (visible, disabled) and the hotkeys that change the
 * config stand down. A store outside React because the preset list that starts a preview, the config UI (the sidebar and the
 * pop-out window, both rendered by the main window's React) and `main.ts`'s hotkeys all read it. It also knows which preview holds the
 * lock, so starting one from another list, picker or window ends it first.
 */
export class PreviewLock {
  private locked = false
  private picker: OptionGroup | null = null
  private endHolder: (() => void) | null = null
  private readonly listeners = new Set<Listener>()

  isLocked = (): boolean => this.locked

  /** The picker that stays usable while the rest is locked: the one the previewed option was picked from. */
  getOpenPicker = (): OptionGroup | null => this.picker

  set = (locked: boolean, openPicker: OptionGroup | null = null): void => {
    if (locked === this.locked && openPicker === this.picker) return
    this.locked = locked
    this.picker = openPicker
    ;[...this.listeners].forEach((listener) => listener())
  }

  /** Locks for a preview, which `end` puts an end to. One that already runs is ended first. */
  take = (end: () => void, openPicker: OptionGroup | null = null): void => {
    this.endOther(end)
    this.endHolder = end
    this.set(true, openPicker)
  }

  /** Ends the preview that holds the lock, unless it is `end`'s own. */
  endOther = (end: () => void): void => {
    if (this.endHolder !== end) this.endHolder?.()
  }

  /** Unlocks, if the preview `end` belongs to holds the lock. */
  release = (end: () => void): void => {
    if (this.endHolder !== end) return
    this.endHolder = null
    this.set(false)
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
}

export const previewLock = new PreviewLock()

/** Why the look can't be saved while a preview runs. */
export const previewLockMessage = (): string => (previewLock.getOpenPicker() ? PREMIUM_OPTION_PREVIEW_MESSAGE : PREMIUM_PREVIEW_MESSAGE)

export const useOpenPicker = (): OptionGroup | null => useSyncExternalStore(previewLock.subscribe, previewLock.getOpenPicker)

export const usePreviewLocked = (): boolean => useSyncExternalStore(previewLock.subscribe, previewLock.isLocked)
