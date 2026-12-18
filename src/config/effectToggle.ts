import { EffectSwitchKey } from './effects'
import { ghostKey, ghostStore, GhostValue } from '../utils/ghostStore'

/** What toggling an effect sets: the opposite of what is on screen, which is Auto's ghost when it holds the switch, else the stored value. */
export const nextEffectValue = (stored: boolean, ghost: GhostValue | null): boolean => !(typeof ghost === 'boolean' ? ghost : stored)

/** `nextEffectValue` for an effect as it is right now. Every toggle of an effect Auto can hold uses it: the hotkeys, the chips and the mobile buttons. */
export const nextEffectState = (effect: EffectSwitchKey): boolean =>
  nextEffectValue(window.config.effects[effect].value, ghostStore.get(ghostKey('effects', effect)))
