import type { LayerType } from '../config/configDefaults'
import type { EffectSwitchKey } from '../config/effects'

// What a visitor does, for the tour to follow. Fed where the input arrives (ConfigProvider's actions, the steering, the microphone), in both
// shells and the pop-out alike. What the app does by itself (a preset load, a reset, the tour's own layer setup) is not in it.

/** shape: a named fractal shape. glide: one from the Morph slider or the Shape pad. knob: one of the orbit's five. region: where a layer shows. */
export type TourPick = 'fractalType' | 'shape' | 'glide' | 'orbitType' | 'sprite' | 'knob' | 'logoType' | 'logo' | 'clip' | 'camera' | 'region' | 'palette'
/** unavailable: no microphone, or one that can't be opened or routed. */
export type MicOutcome = 'granted' | 'denied' | 'unavailable'
export type SteerInput = 'mouse' | 'keys' | 'touch' | 'wheel' | 'pad'

export type TourEvent =
  | { type: 'layer'; layer: LayerType; on: boolean }
  /** `camera` is the choice of the live camera, not that it opened (`cameraSource` says that). */
  | { type: 'pick'; pick: TourPick }
  /** Whether the camera is open, for a step that waits for it. */
  | { type: 'camera'; isLive: boolean }
  | { type: 'effect'; effect: EffectSwitchKey; on: boolean }
  | { type: 'beat' }
  | { type: 'mic'; outcome: MicOutcome }
  | { type: 'steer'; input: SteerInput }

type Listener = (event: TourEvent) => void

export class TourEvents {
  private readonly listeners = new Set<Listener>()
  private muted = 0

  /**
   * Listeners run inside the action that emits, when a config change may still be queued in React: one that changes the config itself
   * should wait for a later task, or it can drop that change.
   */
  emit = (event: TourEvent): void => {
    if (this.muted > 0) return
    ;[...this.listeners].forEach((listener) => listener(event))
  }

  /** Runs `write` without its events: it is the app's doing, not the visitor's. Only covers what happens before it returns. */
  mute = (write: () => void): void => {
    this.muted++
    try {
      write()
    } finally {
      this.muted--
    }
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
}

export const tourEvents = new TourEvents()
