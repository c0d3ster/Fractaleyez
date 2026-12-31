/** Every effect with its hotkey, in the order the Effects section, the mobile dock and the keys Q to I share. The kaleidoscope leads. */
export const EFFECTS = [
  { key: 'kaleidoscope', hotkey: 'q' },
  { key: 'wobWob', hotkey: 'w' },
  { key: 'switcheroo', hotkey: 'e' },
  { key: 'colorShift', hotkey: 'r' },
  { key: 'glow', hotkey: 't' },
  { key: 'cyclone', hotkey: 'y' },
  { key: 'shockwave', hotkey: 'u' },
  { key: 'rgbShift', hotkey: 'i' },
] as const

export type EffectSwitchKey = (typeof EFFECTS)[number]['key']
/** The effects besides the kaleidoscope, which has a dial and a chip of its own. */
export type EffectKey = Exclude<EffectSwitchKey, 'kaleidoscope'>

export const ALL_EFFECT_KEYS: readonly EffectSwitchKey[] = EFFECTS.map(({ key }) => key)

export const EFFECT_KEYS: readonly EffectKey[] = ALL_EFFECT_KEYS.filter((key): key is EffectKey => key !== 'kaleidoscope')

export const effectHotkey = (effect: EffectSwitchKey): string => EFFECTS.find(({ key }) => key === effect)?.hotkey ?? ''
