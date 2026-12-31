import React from 'react'
import './LayerTabs.css'

import type { LayerType } from '../../config/configDefaults'
import { LAYER_REGISTRY } from '../../config/layers'
import { tourTarget } from '../../tour/tourTargets'
import { LAYER_SUB_TABS, type LayerSubTab, SUB_TAB_LABELS } from './subTabs'

type LayerTabsProps = {
  layer: LayerType
  current: LayerSubTab
  onPick: (tab: LayerSubTab) => void
}

/** A layer's sub-tabs under its picker, in the expanded view and the sidebar (the mobile pages draw their own, sized for a finger). */
export const LayerTabs = ({ layer, current, onPick }: LayerTabsProps): React.ReactElement => (
  <div className='layer-tabs' role='tablist' aria-label={`${LAYER_REGISTRY[layer].label} settings`}>
    {LAYER_SUB_TABS[layer].map((tab) => (
      <button
        key={tab}
        type='button'
        role='tab'
        aria-selected={tab === current}
        className={`layer-tabs__tab${tab === current ? ' layer-tabs__tab--active' : ''}`}
        {...tourTarget(`tab-${layer}-${tab}`)}
        onClick={() => onPick(tab)}
      >
        {SUB_TAB_LABELS[tab]}
      </button>
    ))}
  </div>
)
