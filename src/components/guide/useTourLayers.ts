import { useEffect, useLayoutEffect, useRef } from 'react'

import { tour, TourLayers } from '../../tour'
import { tourDimming } from '../../tour/tourDimming'
import { tourEvents } from '../../tour/tourEvents'
import { isMobileShell } from '../../utils/useMobileShell'
import { type ConfigContextValue, type ConfigSnapshot, useConfigContext } from '../config/context/ConfigProvider'
import { previewLock } from '../presets/previewLock'

/** Runs `then` now, or once the premium preview that is running has put back its own look. */
const afterPreview = (then: () => void): void => {
  if (!previewLock.isLocked()) {
    then()
    return
  }
  const stop = previewLock.subscribe(() => {
    stop()
    then()
  })
}

/** Has the live config's layers and the dimming follow the tour. */
export const useTourLayers = (): void => {
  const context = useConfigContext()
  // The tour outlasts a change of the context (a list that loads), so it reads the latest.
  const latest = useRef<ConfigContextValue>(context)
  useLayoutEffect(() => {
    latest.current = context
  })

  useEffect(() => {
    const layers = new TourLayers<ConfigSnapshot>({
      getLayers: () => window.config.layers,
      setLayerEnabled: (id, enabled) => latest.current.setLayerEnabled(id, enabled),
      // A guest keeps what the tour turned on. Somebody with an account was in the middle of a look of their own.
      saveLook: () => (latest.current.isSignedIn ? latest.current.snapshotConfig() : null),
      restoreLook: (look) => afterPreview(() => latest.current.revertConfig(look)),
      turnsLayersOn: isMobileShell,
    }, tourDimming, tourEvents)
    const follow = (): void => layers.follow(tour.getSnapshot())
    follow()
    return tour.subscribe(follow)
  }, [])
}
