import { EFFECTS, EffectSwitchKey } from './effects'
import { LayerType } from './configDefaults'
import { LAYER_REGISTRY } from './layers'
import { userConfig } from './user.config'
import { GhostValue } from '../utils/ghostStore'

export type HotkeyAction =
  | { type: 'layer'; layer: LayerType }
  | { type: 'effect'; effect: EffectSwitchKey }
  | { type: 'camera' }
  | { type: 'configWindow' }
  | { type: 'sidebar' }
  | { type: 'hud' }
  | { type: 'preset'; index: number }

export type Hotkey = { key: string; action: HotkeyAction }

/**
 * Every letter and number hotkey. main.ts runs the layers, the effects and the camera, Sidebar.tsx the two menu keys; the presets
 * (Presets.tsx) and the HUD (hud-controller.ts) read their own keys and are listed here so a clash shows (hotkeys.test.ts).
 */
export const HOTKEYS: readonly Hotkey[] = [
  ...Array.from({ length: 9 }, (_, index): Hotkey => ({ key: String(index + 1), action: { type: 'preset', index } })),
  ...EFFECTS.map(({ key, hotkey }): Hotkey => ({ key: hotkey, action: { type: 'effect', effect: key } })),
  ...Object.values(LAYER_REGISTRY).map(({ key, hotkey }): Hotkey => ({ key: hotkey, action: { type: 'layer', layer: key } })),
  { key: 'c', action: { type: 'camera' } },
  { key: userConfig.hudToggleKey, action: { type: 'hud' } },
  { key: 'm', action: { type: 'configWindow' } },
  { key: 'n', action: { type: 'sidebar' } },
]

type KeyPress = Pick<KeyboardEvent, 'key' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey'>

const FIELD_TAGS: readonly string[] = ['INPUT', 'TEXTAREA', 'SELECT']

/** What a key press on the main document does, or null when it repeats, belongs to the browser (Ctrl+C) or goes to a focused field. */
export const readHotkey = ({ key, repeat, ctrlKey, metaKey, altKey }: KeyPress, focusedTag?: string): HotkeyAction | null => {
  if (repeat || ctrlKey || metaKey || altKey) return null
  if (focusedTag !== undefined && FIELD_TAGS.includes(focusedTag)) return null
  return HOTKEYS.find((hotkey) => hotkey.key === key.toLowerCase())?.action ?? null
}

/** What an effect's hotkey sets: the opposite of what is on screen, which is Auto's ghost when it holds the switch, else the stored value. */
export const nextEffectValue = (stored: boolean, ghost: GhostValue | null): boolean => !(typeof ghost === 'boolean' ? ghost : stored)
