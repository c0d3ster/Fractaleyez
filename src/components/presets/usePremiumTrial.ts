import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { trackEvent } from '../../analytics'
import type { ConfigSnapshot } from '../config/context/ConfigProvider'
import { isPreviewedToday, recordPreview } from './previewRecord'
import { previewLock } from './previewLock'
import { revertInPlace } from './revertInPlace'
import { PreviewTrial, type TrialState } from './previewTrial'

type UsePremiumTrialOptions = {
  /** What it previews, for the analytics. */
  of: 'option' | 'preset'
  snapshotConfig: () => ConfigSnapshot
  revertConfig: (snapshot: ConfigSnapshot) => void
  /** See `PreviewTrial`'s `loadCount`. */
  loadCount?: () => number
}

type PremiumTrial = TrialState & { trial: PreviewTrial<ConfigSnapshot> }

/** A premium preview (`PreviewTrial`) of the live config, for whatever starts one: the preset list, or an option's picker. */
export const usePremiumTrial = (options: UsePremiumTrialOptions): PremiumTrial => {
  // Read live, so the trial outlasts a change of the callbacks.
  const latest = useRef(options)
  latest.current = options
  const create = useCallback((): PreviewTrial<ConfigSnapshot> => new PreviewTrial<ConfigSnapshot>({
    lock: previewLock,
    snapshot: () => latest.current.snapshotConfig(),
    // A preview with a `loadCount` loads and moves nothing itself (an option's), so its revert leaves the view and a pending load alone.
    revert: (look) => {
      const { revertConfig, loadCount } = latest.current
      if (loadCount) revertInPlace(look, revertConfig)
      else revertConfig(look)
    },
    isPreviewedToday: (key) => isPreviewedToday(key),
    recordPreview: (key) => {
      recordPreview(key)
      trackEvent({ name: 'Premium preview started', of: latest.current.of })
    },
    loadCount: options.loadCount,
  }), [])
  const [trial] = useState(create)
  const state = useSyncExternalStore(trial.subscribe, trial.getState)

  // The pop-out's preset list unmounts with its window: a preview it started ends there, config put back.
  useEffect(() => () => trial.dismiss(), [trial])

  return { ...state, trial }
}
