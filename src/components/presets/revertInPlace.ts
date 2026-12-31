import { keepingPresetLoad } from '../../config/presetLoads'
import { currentStart } from '../../config/presetStart'
import type { ConfigSnapshot } from '../config/context/ConfigProvider'

/**
 * Puts a look back for a preview that only changed the config: the view stays where it is now (the logo's heading is left alone), and a
 * preset that is still loading still arrives.
 */
export const revertInPlace = (look: ConfigSnapshot, revert: (before: ConfigSnapshot) => void): void => {
  keepingPresetLoad(() => revert({ ...look, start: { ...currentStart(window.config), logoBearing: null } }))
}
