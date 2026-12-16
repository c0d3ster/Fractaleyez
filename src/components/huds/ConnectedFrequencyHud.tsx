import React, { useCallback, useMemo } from 'react'
import { DEFAULT_ENABLED_BANDS, ONSET_BANDS, isValidBandSelection } from 'beatsense'
import { FrequencyHud } from 'beatsense-ui'

import { useConfigContext } from '../config/context/ConfigProvider'

const VISIBLE_BANDS = ONSET_BANDS.length

type ConnectedFrequencyHudProps = {
  /** The bars' height in the HUD's units (FrequencyHud's `barHeight`). */
  barHeight?: number
}

/** The Frequency HUD with its band toggles wired to the user's saved settings and to window.enabledFreqBands, which the beat detector reads. */
export const ConnectedFrequencyHud = ({ barHeight }: ConnectedFrequencyHudProps): React.ReactElement => {
  const { userSettings, updateUserSettings } = useConfigContext()
  // The saved setting wins as soon as there is one (cached, then /api/me, then the viewer's own toggles); without one, what the live
  // global holds. Read from the settings, not copied, so a sign-out or a user switch shows here too.
  const saved = userSettings?.hud?.enabledFreqBands
  const enabledBands = useMemo<boolean[]>(
    () => (isValidBandSelection(saved) ? saved : window.enabledFreqBands ?? DEFAULT_ENABLED_BANDS).slice(0, VISIBLE_BANDS),
    [saved],
  )

  const handleEnabledBandsChange = useCallback((next: boolean[]): void => {
    // Sync to global: visible bands toggle, hidden high bands stay false
    const live = window.enabledFreqBands
    if (live) next.forEach((on, idx) => { live[idx] = on })
    updateUserSettings({ hud: { enabledFreqBands: next } })
  }, [updateUserSettings])

  return <FrequencyHud enabledBands={enabledBands} onEnabledBandsChange={handleEnabledBandsChange} barHeight={barHeight} />
}
