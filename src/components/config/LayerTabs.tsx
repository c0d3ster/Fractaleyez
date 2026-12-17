import React from 'react'
import './LayerTabs.css'

import type { LayerType } from '../../config/configDefaults'
import { isFeatureEnabled } from '../../config/featureFlags'
import { LAYER_REGISTRY } from '../../config/layers'
import { type LayerSubTab, layerSubTabs, resolveSubTab, showsSubTabs, SUB_TAB_LABELS } from './subTabs'

/** A layer's sub-tabs and the one on show. */
export const useLayerSubTabs = (layer: LayerType, picked: LayerSubTab | null): { tabs: readonly LayerSubTab[]; current: LayerSubTab | null } => {
  const tabs = layerSubTabs(layer, isFeatureEnabled('fractalTypes'))
  return { tabs, current: resolveSubTab(tabs, picked) }
}

type LayerTabsProps = {
  layer: LayerType
  tabs: readonly LayerSubTab[]
  current: LayerSubTab | null
  onPick: (tab: LayerSubTab) => void
}

/** A layer's sub-tabs under its picker, in the expanded view and the sidebar (the mobile pages draw their own, sized for a finger). */
export const LayerTabs = ({ layer, tabs, current, onPick }: LayerTabsProps): React.ReactElement | null => {
  if (!showsSubTabs(tabs)) return null
  return (
    <div className='layer-tabs' role='tablist' aria-label={`${LAYER_REGISTRY[layer].label} settings`}>
      {tabs.map((tab) => (
        <button
          key={tab}
          type='button'
          role='tab'
          aria-selected={tab === current}
          className={`layer-tabs__tab${tab === current ? ' layer-tabs__tab--active' : ''}`}
          onClick={() => onPick(tab)}
        >
          {SUB_TAB_LABELS[tab]}
        </button>
      ))}
    </div>
  )
}
