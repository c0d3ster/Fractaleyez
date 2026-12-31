import { keepingPresetLoad } from '../../config/presetLoads'
import { currentStart } from '../../config/presetStart'
import type { ConfigSnapshot } from '../config/context/ConfigProvider'

/**
 * Puts a look back for a preview that only changed the config: the view stays where it is now (the logo's heading is left alone), and a
 * preset that is still loading still arrives. The fractal shape is the look's own: a Type previewed over it has taken it off.
 */
export const revertInPlace = (look: ConfigSnapshot, revert: (before: ConfigSnapshot) => void): void => {
  keepingPresetLoad(() => revert({ ...look, start: { ...currentStart(window.config), logoBearing: null, shape: look.start.shape } }))
}
