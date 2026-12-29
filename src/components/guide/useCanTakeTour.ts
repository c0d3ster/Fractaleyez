import { isFeatureEnabled } from '../../config/featureFlags'
import { usePreviewLocked } from '../presets/previewLock'

/** Whether to offer "Take the tour". Not during a premium preview: its end puts back the look from before it, over the tour's layers. */
export const useCanTakeTour = (): boolean => {
  const isPreviewing = usePreviewLocked()
  return isFeatureEnabled('onboarding') && !isPreviewing
}
