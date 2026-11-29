import type { PresetMeta } from '../config/context/ConfigProvider'
import { USER_REFERENCE } from '../../utils/userReference'

// The @user pack and its presets show the viewer's own name and logo, so they mean nothing to a guest and are hidden until sign-in.

const isUserPack = (pack: string): boolean => pack.includes(USER_REFERENCE)

const isUserPreset = (preset: PresetMeta): boolean =>
  preset.name.includes(USER_REFERENCE) || preset.label.includes(USER_REFERENCE)
  || (preset.packs?.length ? preset.packs.every(isUserPack) : isUserPack(preset.pack))

/** The presets a viewer sees: everything when signed in; for a guest, none of the @user presets and no @user pack. */
export const presetsForViewer = (presets: PresetMeta[], isSignedIn: boolean): PresetMeta[] => {
  if (isSignedIn) return presets
  return presets
    .filter((preset) => !isUserPreset(preset))
    .map((preset) => (preset.packs?.some(isUserPack) ? { ...preset, packs: preset.packs.filter((pack) => !isUserPack(pack)) } : preset))
}
