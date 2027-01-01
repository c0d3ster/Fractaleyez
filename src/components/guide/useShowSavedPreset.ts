import { useEffect, useRef, useSyncExternalStore } from 'react'

import { tour, type TourStatus } from '../../tour'
import { useMobileShell } from '../../utils/useMobileShell'
import { useConfigContext } from '../config/context/ConfigProvider'
import { openMenu } from '../mobile/menuBus'
import { presetSpotlight } from '../presets/presetSpotlight'
import { openSidebar } from '../sidebar/sidebarBus'
import { useVisualUp } from './useVisualUp'

/** Long enough for the menu to open and the list to light it up. */
const SHOWN_MS = 2500

const readStatus = (): TourStatus => tour.getSnapshot().status

/** Once a look from an earlier tour is saved (the eye's offer), opens the menu on the presets with the new one lit. A tour that is on shows it itself (useClosing.ts). */
export const useShowSavedPreset = (): void => {
  const { presets, tourSave: { result } } = useConfigContext()
  const isPhone = useMobileShell()
  const isVisualUp = useVisualUp()
  const status = useSyncExternalStore(tour.subscribe, readStatus)
  const answered = useRef(result)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  useEffect(() => {
    if (result === answered.current) return
    if (result?.status !== 'saved' || (status !== 'idle' && status !== 'done')) {
      answered.current = result
      return
    }
    const { id } = result.saved
    if (!isVisualUp || !presets.some((preset) => preset.id === id)) return
    answered.current = result
    if (isPhone) openMenu('presets')
    else openSidebar('presets')
    presetSpotlight.show(id)
    timer.current = window.setTimeout(presetSpotlight.clear, SHOWN_MS)
  }, [result, status, presets, isPhone, isVisualUp])
}
