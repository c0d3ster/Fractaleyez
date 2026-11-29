import React, { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react'

import type { LayerKey } from '../../config/configDefaults'
import { LAYER_REGISTRY } from '../../config/layers'
import { useConfigContext } from '../config/context/ConfigProvider'
import { useConfigSelector } from '../config/context/useConfigSelector'
import { ConfigSectionItems, isResettableSection } from '../config/ConfigSectionItems'
import { LayerHeader } from '../config/LayerHeader'
import { PreviewLockFrame } from '../presets/PreviewLockFrame'
import { Presets, type PresetSelection } from '../presets/Presets'
import { SavePreset } from '../presets/SavePreset'
import { BottomSheet } from './BottomSheet'
import { BAR_LAYERS } from './BottomBar'
import { setMenuOpen, subscribeOpenMenu } from './menuBus'
import { CLOSED_MENU, MENU_TAB_LABELS, MENU_TABS, type MenuTab, menuSheetReducer, scrollLeftToShow } from './menuSheetState'
import { SCROLL_FADE_PX } from './scrollFades'
import { useScrollFades } from './useScrollFades'
import './MenuSheet.css'

// The mobile menu (docs/mobile-design/MenuHalf.html): a bottom sheet with a tab per part of the config. Opened through the menu
// bus (the bar's menu button, the long-press, a layer button's long-press onto that layer's page). While it is open the menu bus
// says so, which pauses the gestures (main.ts) and brings the badge back in Limited and None.

const Chevron = ({ back = false }: { back?: boolean }): React.ReactElement => (
  <svg aria-hidden='true' width={back ? 18 : 16} height={back ? 18 : 16} viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
    <path d={back ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
  </svg>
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
            onClick={() => onTab(key)}
          >
            {MENU_TAB_LABELS[key]}
          </button>
        ))}
      </div>
    </div>
  )
}

type LayerRowProps = { layerKey: LayerKey; onOpen: (layer: LayerKey) => void }

/** The desktop layer header (power, name, blend, opacity, order, reset; drag across for opacity) and an arrow to the layer's page. */
const LayerRow = ({ layerKey, onOpen }: LayerRowProps): React.ReactElement => {
  const { resetConfigSection, resetVideoClips } = useConfigContext()
  const enabled = useConfigSelector((config) => config.layers.meta[layerKey].enabled.value)
  const { label, popupColumn } = LAYER_REGISTRY[layerKey]

  // As in the sidebar: Video restores the preset's clips, the others every section the layer owns.
  const reset = useCallback(() => {
    if (layerKey === 'video') {
      resetVideoClips()
      return
    }
    popupColumn.filter(isResettableSection).forEach((section) => { void resetConfigSection(section) })
  }, [layerKey, popupColumn, resetConfigSection, resetVideoClips])

  return (
    <div className={`menu-layer-row${enabled ? '' : ' menu-layer-row--off'}`} data-menu-layer={layerKey}>
      <LayerHeader layerKey={layerKey} title={label} onReset={reset} />
      <button type='button' className='menu-layer-row__open' aria-label={`Open ${label}`} onClick={() => onOpen(layerKey)}>
        <Chevron />
      </button>
    </div>
  )
}

/** One row per layer in order of importance; the number in each header is its real place in the stack, the rows never reorder. */
const LayersTab = ({ onOpen }: { onOpen: (layer: LayerKey) => void }): React.ReactElement => (
  <div className='menu-layers'>
    {BAR_LAYERS.map((key) => <LayerRow key={key} layerKey={key} onOpen={onOpen} />)}
  </div>
)

/** The sidebar's preset list and save button. No design yet. */
const PresetsTab = (): React.ReactElement => {
  const [prefill, setPrefill] = useState<PresetSelection | null>(null)
  return (
    <div className='menu-presets'>
      <div className='menu-presets__head'>
        <SavePreset prefill={prefill} onSaved={() => setPrefill(null)} />
      </div>
      <Presets
        onSelect={setPrefill}
        onPackSelect={(pack: string) => setPrefill((prev) => (prev ? { ...prev, pack } : { name: '', label: '', pack, isOwn: false }))}
      />
    </div>
  )
}

/** The sidebar's Audio section. No design yet. */
const AudioTab = (): React.ReactElement => {
  const { updateConfigItem } = useConfigContext()
  return (
    <div className='menu-config-items'>
      <ConfigSectionItems name='audio' onChange={updateConfigItem} />
    </div>
  )
}

/** Filled by `#366`. */
const Placeholder = ({ tab }: { tab: MenuTab }): React.ReactElement => (
  <div className='sheet-placeholder' data-menu-slot={tab}>{MENU_TAB_LABELS[tab]} controls are on their way.</div>
)

/** A layer's page. `#365` fills the slot. */
const LayerPage = ({ layerKey }: { layerKey: LayerKey }): React.ReactElement => (
  <div className='menu-layer-page' data-layer-page={layerKey} />
)

const TabBody = ({ tab, onOpenLayer }: { tab: MenuTab; onOpenLayer: (layer: LayerKey) => void }): React.ReactElement => {
  switch (tab) {
  case 'layers':
    return <LayersTab onOpen={onOpenLayer} />
  case 'audio':
    return <AudioTab />
  default:
    return <Placeholder tab={tab} />
  }
}

export const MenuSheet = (): React.ReactElement | null => {
  const [state, dispatch] = useReducer(menuSheetReducer, CLOSED_MENU)
  const { open, tab, layerPage } = state

  useEffect(() => subscribeOpenMenu((page) => dispatch({ type: 'open', page })), [])

  // The menu bus pauses the gestures while this is true (main.ts), so the sheet does not pause them itself.
  useEffect(() => setMenuOpen(open), [open])
  useEffect(() => () => setMenuOpen(false), [])

  const close = useCallback(() => dispatch({ type: 'close' }), [])
  const selectTab = useCallback((next: MenuTab) => dispatch({ type: 'tab', tab: next }), [])
  const openLayer = useCallback((layer: LayerKey) => dispatch({ type: 'layerPage', layer }), [])

  const head = layerPage
    ? (
      <div className='sheet-page-head'>
        <button type='button' className='sheet-back' aria-label='Back to Layers' onClick={() => dispatch({ type: 'back' })}>
          <Chevron back />
        </button>
        <span className='sheet-page-title'>{LAYER_REGISTRY[layerPage].label}</span>
      </div>
    )
    : <TabPills tab={tab} onTab={selectTab} />

  return (
    <BottomSheet open={open} onClose={close} label='Menu' head={head} className='menu-sheet'>
      <div data-menu-page={layerPage ?? tab}>
        {/* Presets stay usable during a premium preview, as in the sidebar; the config controls are locked. */}
        {tab === 'presets'
          ? <PresetsTab />
          : (
            <PreviewLockFrame>
              {layerPage ? <LayerPage layerKey={layerPage} /> : <TabBody tab={tab} onOpenLayer={openLayer} />}
            </PreviewLockFrame>
          )}
      </div>
    </BottomSheet>
  )
}
