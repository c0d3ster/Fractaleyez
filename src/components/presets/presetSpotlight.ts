import { useSyncExternalStore } from 'react'

type Listener = () => void

/** Has the preset lists go to a preset and light it up, also a list that only mounts now (the phone's menu sheet). */
export class PresetSpotlight {
  private id: string | null = null
  private readonly listeners = new Set<Listener>()

  getId = (): string | null => this.id

  show = (id: string): void => this.set(id)

  clear = (): void => this.set(null)

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private set = (id: string | null): void => {
    if (id === this.id) return
    this.id = id
    ;[...this.listeners].forEach((listener) => listener())
  }
}

export const presetSpotlight = new PresetSpotlight()

export const usePresetSpotlight = (): string | null => useSyncExternalStore(presetSpotlight.subscribe, presetSpotlight.getId)
