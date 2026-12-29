import React, { useSyncExternalStore } from 'react'
import './LayerTabs.css'

import type { AppConfig, LayerType } from '../../config/configDefaults'
import { isFeatureEnabled } from '../../config/featureFlags'
import { LAYER_REGISTRY } from '../../config/layers'
import { tourTarget } from '../../tour/tourTargets'
import { presetBaselineStore, useConfigSelector } from './context/useConfigSelector'
import { showsPeopleTab } from './peopleEffects'
import { type LayerSubTab, layerSubTabs, resolveSubTab, showsSubTabs, SUB_TAB_LABELS } from './subTabs'

const selectPeople = (config: AppConfig): AppConfig['people'] => config.people
const readLoadedPeople = (): AppConfig['people'] => presetBaselineStore.get().people

/** A layer's sub-tabs and the one on show. */
export const useLayerSubTabs = (layer: LayerType, picked: LayerSubTab | null): { tabs: readonly LayerSubTab[]; current: LayerSubTab | null } => {
  const current = useConfigSelector(selectPeople)
  const loaded = useSyncExternalStore(presetBaselineStore.subscribe, readLoadedPeople)
  const peopleTab = showsPeopleTab({ flagOn: isFeatureEnabled('peopleEffects'), current, loaded })
  const tabs = layerSubTabs(layer, { fractalTypes: isFeatureEnabled('fractalTypes'), peopleTab })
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
          {...tourTarget(`tab-${layer}-${tab}`)}
          onClick={() => onPick(tab)}
        >
          {SUB_TAB_LABELS[tab]}
        </button>
      ))}
    </div>
  )
}
