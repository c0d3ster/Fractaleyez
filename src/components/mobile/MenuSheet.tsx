import React, { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'

import type { LayerType } from '../../config/configDefaults'
import { layerType } from '../../config/layers'
import { useConfigContext } from '../config/context/ConfigProvider'
import { ConfigSectionItems } from '../config/ConfigSectionItems'
import { AudioAnalysis } from '../huds/AudioAnalysis'
import { LayerUndoBar } from '../config/LayerUndoBar'
import { tourTarget } from '../../tour/tourTargets'
import { useLayerStack } from '../config/useLayerStack'
import { PreviewLockFrame } from '../presets/PreviewLockFrame'
import { Presets, type PresetSelection } from '../presets/Presets'
import { SavePreset } from '../presets/SavePreset'
import { AddLayerGrid } from './AddLayerGrid'
import { BottomSheet } from './BottomSheet'
import { subscribeShowSubTab } from '../config/subTabBus'
import type { LayerSubTab } from '../config/subTabs'
import { BackIcon, LayerPage, LayerPageHead } from './LayerPage'
import { LayersTab, LayerTotal } from './LayersTab'
import { ConfigMenuTabBody } from './MenuTabs'
import { setMenuOpen, subscribeCloseMenu, subscribeOpenAccount, subscribeOpenMenu } from './menuBus'
import { rememberedMenu, rememberMenu } from './menuMemory'
import { ADD_LAYER_PAGE, MENU_TAB_LABELS, MENU_TABS, type MenuTab, menuSheetReducer, scrollLeftToShow } from './menuSheetState'
import { SCROLL_FADE_PX } from './scrollFades'
import { useScrollFades } from './useScrollFades'
import './MenuSheet.css'

// The mobile menu (docs/mobile-design/MenuHalf.html): a bottom sheet with a tab per part of the config. Opened through the menu
// bus (the bar's menu button, the long-press, a layer button's long-press onto that layer's page). While it is open the menu bus
// says so, which pauses the gestures (main.ts) and brings the badge back in Limited and None.

/** The add grid's top row: back to the Layers tab, and how many layers the stack holds. */
const AddLayerHead = ({ count, onBack }: { count: number; onBack: () => void }): React.ReactElement => (
  <div className='sheet-page-head'>
    <button type='button' className='sheet-back' aria-label='Back to Layers' {...tourTarget('menu-layers')} onClick={onBack}>
      <BackIcon />
    </button>
    <span className='sheet-page-title sheet-page-title--add'>Add a layer</span>
    <LayerTotal count={count} />
  </div>
)

type TabPillsProps = { tab: MenuTab; onTab: (tab: MenuTab) => void }

/**
 * The tab row, clipped inside the sheet with a fade on each edge that has more pills past it. The active pill is always scrolled
 * fully into view, clear of the fades, since the sheet can open on a later tab.
 */
const TabPills = ({ tab, onTab }: TabPillsProps): React.ReactElement => {
  const rowRef = useRef<HTMLDivElement>(null)
  const firstRef = useRef(true)
  const fades = useScrollFades(rowRef)

  useLayoutEffect(() => {
    const row = rowRef.current
    const pill = row?.querySelector<HTMLElement>(`[data-menu-tab="${tab}"]`)
    if (!row || !pill) return
    const left = scrollLeftToShow({ scrollLeft: row.scrollLeft, viewWidth: row.clientWidth, left: pill.offsetLeft, width: pill.offsetWidth }, SCROLL_FADE_PX)
    if (left !== row.scrollLeft) row.scrollTo({ left, behavior: firstRef.current ? 'auto' : 'smooth' })
    firstRef.current = false
  }, [tab])

  return (
    <div className='scroll-fades' data-fade-left={fades.left ? 'on' : 'off'} data-fade-right={fades.right ? 'on' : 'off'}>
      <div ref={rowRef} className='sheet-pills' role='tablist' aria-label='Menu tabs'>
        {MENU_TABS.map((key) => (
          <button
            key={key}
            type='button'
            role='tab'
            className='sheet-pill'
            aria-selected={key === tab}
            data-menu-tab={key}
            {...((key === 'layers' || key === 'color' || key === 'effects') && tourTarget(`menu-${key}`))}
            onClick={() => onTab(key)}
          >
            {MENU_TAB_LABELS[key]}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * The sidebar's packs and presets (no design yet): the packs on top, the save form's pack and name under them, then every preset of
 * the pack in a list that scrolls on its own (a user can have any number) and fades at its bottom edge while there is more below.
 */
const PresetsTab = (): React.ReactElement => {
  const [prefill, setPrefill] = useState<PresetSelection | null>(null)
  return (
    <div className='menu-presets'>
      <Presets
        list
        betweenPacksAndPresets={(
          <div className='menu-presets__save'>
            <SavePreset prefill={prefill} onSaved={() => setPrefill(null)} />
          </div>
        )}
        onSelect={setPrefill}
        onPackSelect={(pack: string) => setPrefill((prev) => (prev ? { ...prev, pack } : { name: '', label: '', pack, isOwn: false }))}
      />
    </div>
  )
}

/** The sidebar's Audio section, with the analysis behind its switch under it. No design yet. */
const AudioTab = (): React.ReactElement => {
  const { updateConfigItem } = useConfigContext()
  return (
    <div className='menu-config-items' {...tourTarget('section-audio')}>
      <ConfigSectionItems name='audio' onChange={updateConfigItem} />
      <AudioAnalysis surface='mobile' />
    </div>
  )
}

type TabBodyProps = { tab: MenuTab; onOpenLayer: (layer: LayerType) => void; onAdd: () => void }

const TabBody = ({ tab, onOpenLayer, onAdd }: TabBodyProps): React.ReactElement => {
  switch (tab) {
  case 'layers':
    return <LayersTab onOpen={onOpenLayer} onAdd={onAdd} />
  case 'audio':
    return <AudioTab />
  case 'presets':
    // Drawn outside the preview lock by MenuSheet.
    return <PresetsTab />
  default:
    return <ConfigMenuTabBody tab={tab} />
  }
}

export const MenuSheet = (): React.ReactElement | null => {
  // Reopens where it was left (Presets on a fresh page), also if the shell mounts the sheet again.
  const [state, dispatch] = useReducer(menuSheetReducer, undefined, rememberedMenu)
  const { open, tab, adding, subTab } = state
  const { addLayer, removeLayer } = useConfigContext()
  const { ids } = useLayerStack()
  const inStack = useMemo(() => ids.map(layerType), [ids])
  // The page last left open may be of a layer that a preset has since taken out of the stack; the rows show instead.
  const layerPage = state.layerPage !== null && inStack.includes(state.layerPage) ? state.layerPage : null

  useEffect(() => rememberMenu(state), [state])

  useEffect(() => subscribeOpenMenu((page) => dispatch({ type: 'open', page })), [])
  useEffect(() => subscribeShowSubTab((layer, next) => dispatch({ type: 'subTab', subTab: next, layer })), [])
  // One sheet at a time: the badge's account sheet takes over from this one.
  useEffect(() => subscribeOpenAccount(() => dispatch({ type: 'close' })), [])
  useEffect(() => subscribeCloseMenu(() => dispatch({ type: 'close' })), [])

  // The menu bus pauses the gestures while this is true (main.ts), so the sheet does not pause them itself.
  useEffect(() => setMenuOpen(open), [open])
  useEffect(() => () => setMenuOpen(false), [])

  const close = useCallback(() => dispatch({ type: 'close' }), [])
  const selectTab = useCallback((next: MenuTab) => dispatch({ type: 'tab', tab: next }), [])
  const openLayer = useCallback((layer: LayerType) => dispatch({ type: 'layerPage', layer }), [])
  const selectSubTab = useCallback((next: LayerSubTab) => dispatch({ type: 'subTab', subTab: next }), [])
  const back = useCallback(() => dispatch({ type: 'back' }), [])
  const openAdd = useCallback(() => dispatch({ type: 'add' }), [])
  const add = useCallback((type: LayerType): void => {
    if (addLayer(type)) openLayer(type)
  }, [addLayer, openLayer])
  const removeFromPage = (layer: LayerType): void => {
    removeLayer(layer)
    back()
  }

  const renderHead = (): React.ReactElement => {
    if (layerPage) return <LayerPageHead layer={layerPage} subTab={subTab} onSubTab={selectSubTab} onBack={back} onRemove={() => removeFromPage(layerPage)} />
    if (adding) return <AddLayerHead count={ids.length} onBack={back} />
    return <TabPills tab={tab} onTab={selectTab} />
  }

  const renderBody = (): React.ReactElement => {
    if (layerPage) return <LayerPage layer={layerPage} subTab={subTab} />
    if (adding) return <AddLayerGrid inStack={inStack} onAdd={add} />
    return <TabBody tab={tab} onOpenLayer={openLayer} onAdd={openAdd} />
  }

  return (
    <BottomSheet open={open} onClose={close} label='Menu' head={renderHead()} className='menu-sheet'>
      <div data-menu-page={layerPage ?? (adding ? ADD_LAYER_PAGE : tab)} {...tourTarget('menu-sheet')}>
        {/* Presets stay usable during a premium preview, as in the sidebar; the config controls are locked. */}
        {tab === 'presets'
          ? <PresetsTab />
          : (
            <PreviewLockFrame>
              {renderBody()}
            </PreviewLockFrame>
          )}
      </div>
      {/* Placed against the sheet, so it stays at the bottom while the tab scrolls. */}
      <LayerUndoBar />
    </BottomSheet>
  )
}
