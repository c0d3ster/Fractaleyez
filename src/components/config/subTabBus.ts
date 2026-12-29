import { useCallback, useEffect, useState } from 'react'

import type { LayerType } from '../../config/configDefaults'
import type { LayerSubTab } from './subTabs'

// How the tour opens a layer's sub-tab without a reference to its controls: in the sidebar, the expanded view and the menu sheet alike.

type Listener = (layer: LayerType, subTab: LayerSubTab) => void

const listeners = new Set<Listener>()
/** Asked for and not yet left, for controls that mount later (the sidebar's load the first time it opens). */
const asked = new Map<LayerType, LayerSubTab>()

export const showSubTab = (layer: LayerType, subTab: LayerSubTab): void => {
  asked.set(layer, subTab)
  listeners.forEach((listener) => listener(layer, subTab))
}

export const subscribeShowSubTab = (listener: Listener): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const askedSubTab = (layer: LayerType): LayerSubTab | null => asked.get(layer) ?? null

export const forgetSubTab = (layer: LayerType): void => {
  asked.delete(layer)
}

/** The sub-tab picked on a layer's controls, by the visitor or through showSubTab; null until one was. */
export const usePickedSubTab = (layer: LayerType): [LayerSubTab | null, (subTab: LayerSubTab) => void] => {
  const [picked, setPicked] = useState<LayerSubTab | null>(() => askedSubTab(layer))
  useEffect(() => subscribeShowSubTab((forLayer, subTab) => {
    if (forLayer === layer) setPicked(subTab)
  }), [layer])
  const pick = useCallback((subTab: LayerSubTab): void => {
    forgetSubTab(layer)
    setPicked(subTab)
  }, [layer])
  return [picked, pick]
}
