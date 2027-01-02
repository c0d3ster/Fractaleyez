import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import './Presets.css'
import '../upgrade/PremiumRing.css'

import { connectConfigActions } from '../config/context/ConfigProvider'
import { ConfigSnapshot, PresetRetrieveEvent, PresetMeta, PackMeta } from '../config/context/ConfigProvider'
import { resolveUserName } from '../../utils/userReference'
import { presetsForViewer } from './guestPresets'
import { PresetPicture } from './PresetPicture'
import { tourTarget } from '../../tour/tourTargets'
import { usePresetSpotlight } from './presetSpotlight'
import { pageOf, savedPreset } from './savedPreset'
import { usePremiumTrial } from './usePremiumTrial'
import { PremiumTrialModal } from './PremiumTrialModal'
import { useUpgrade } from '../upgrade/UpgradeProvider'
import { useMoreBelow } from '../../utils/moreBelow'
import { HotkeyBadge } from '../common/HotkeyBadge'
import { useInfo } from '../config/info/info'
import { describeFeel, describeLayers, describePack, type LayerSummary, packLayers, presetPaletteStrip, presetPicture, type PresetPictureSource, summarizeLayers } from './presetSummary'

export type PresetSelection = { name: string; label: string; pack: string; isOwn: boolean; isBuiltIn?: boolean }

/** How long a preset that was just saved stays lit in the list. */
const SAVED_FLASH_MS = 1800

const premiumPackReason = (packName: string): string =>
  `${packName} is a premium pack. Lucid and Third Eye include every built-in premium pack.`

/** Every pack a preset is listed under; a preset can be in several. */
const packsOf = ({ pack, packs }: PresetMeta): string[] => (packs?.length ? packs : pack ? [pack] : [])

type PresetsProps = {
  retrieveConfigPreset: (event: PresetRetrieveEvent) => Promise<void>
  snapshotConfig: () => ConfigSnapshot
  revertConfig: (snapshot: ConfigSnapshot) => void
  presets: PresetMeta[]
  packs?: PackMeta[]
  isSignedIn?: boolean
  userSprite?: string
  userName?: string | null
  expanded?: boolean
  /** Every preset of the pack in one list that scrolls on its own (the mobile menu sheet), instead of pages of nine. */
  list?: boolean
  onSelect?: (preset: PresetSelection) => void
  onPackSelect?: (pack: string) => void
  headerActions?: React.ReactNode
  /** Drawn between the pack row and the presets (the mobile sheet puts the save form there). */
  betweenPacksAndPresets?: React.ReactNode
}

const PresetsInner = ({ retrieveConfigPreset, snapshotConfig, revertConfig, presets: allPresets, packs = [], isSignedIn = false, userSprite, userName = null, expanded = false, list = false, onSelect, onPackSelect, headerActions, betweenPacksAndPresets }: PresetsProps): React.ReactElement => {
  const presets = useMemo(() => presetsForViewer(allPresets, isSignedIn), [allPresets, isSignedIn])
  const [activePack, setActivePack] = useState('All')
  const [page, setPage] = useState(0)
  const [paging, setPaging] = useState(false)
  const [previewMode, setPreviewMode] = useState(false)
  const [trialPresetKey, setTrialPresetKey] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const moreBelow = useMoreBelow(gridRef, list)

  const packMap = useMemo(() => new Map(packs.map(p => [p.name, p])), [packs])
  const info = useInfo()
  // Each preset's layers and feel for the hover line, worked out once per list (a preset without an outline, from a list cached before it
  // existed, is described by its name alone).
  const summaries = useMemo(() => {
    return new Map<PresetMeta, { layers: LayerSummary[]; text: string; feel: string; picture: PresetPictureSource; paletteStrip: string | null } | undefined>(presets.map((preset) => {
      if (!preset.outline) return [preset, undefined]
      // A malformed stored preset (anyone can save one) is described by its name alone, never taking the whole list down.
      try {
        const layers = summarizeLayers(preset.outline)
        // With no layer on nothing takes the palette's colors, so the picture is black with no color strip.
        return [preset, { layers, text: describeLayers(layers), feel: describeFeel(preset.outline), picture: presetPicture(preset.outline, layers), paletteStrip: layers.length > 0 ? presetPaletteStrip(preset.outline) : null }]
      } catch {
        return [preset, undefined]
      }
    }))
  }, [presets])
  const { requestUpgrade } = useUpgrade()

  const { trial, modalVisible, name: trialPackName, secondsLeft } = usePremiumTrial({ of: 'preset', snapshotConfig, revertConfig })

  // Marks a preset premium when every pack it is in is premium. This is only a label: it never decides access.
  const isPremiumPreset = useCallback((preset: PresetMeta): boolean => {
    const names = packsOf(preset)
    return names.length > 0 && names.every(name => packMap.get(name)?.isPremium)
  }, [packMap])

  // A preset loads if any pack it is in is free or the viewer is entitled to it; otherwise it is gated behind the first of its (premium) packs.
  const lockingPack = useCallback((preset: PresetMeta): string | null => {
    const names = packsOf(preset)
    if (!names.length || names.some(name => !packMap.get(name)?.isPremium || packMap.get(name)?.isEntitled)) return null
    return names[0] ?? null
  }, [packMap])

  const packNames = ['All', ...new Set(presets.flatMap(packsOf))]
  const itemsPerPage = expanded ? 18 : 9
  const filtered = activePack === 'All' ? presets : presets.filter(p => packsOf(p).includes(activePack))
  const totalPages = Math.ceil(filtered.length / itemsPerPage)
  const visible = list ? filtered : filtered.slice(page * itemsPerPage, (page + 1) * itemsPerPage)

  // After a save the list goes to the page of the saved preset (in the pack on show when it is in it, else in All) and flashes it, so a
  // preset that lands on a later page is not taken for lost.
  const listedBefore = useRef<typeof presets | null>(null)
  const [justSaved, setJustSaved] = useState<string | null>(null)
  const showSaved = (saved: PresetMeta): void => {
    const pack = activePack === 'All' || packsOf(saved).includes(activePack) ? activePack : 'All'
    const shown = pack === 'All' ? presets : presets.filter((preset) => packsOf(preset).includes(pack))
    if (pack !== activePack) {
      setActivePack(pack)
      setPreviewMode(false)
      onPackSelect?.('')
    }
    setPage(pageOf(shown.indexOf(saved), itemsPerPage))
    setJustSaved(saved.id ?? saved.name)
  }
  useEffect(() => {
    const saved = savedPreset(listedBefore.current, presets)
    listedBefore.current = presets
    if (saved) showSaved(saved)
    // Only the preset list changing is a save: the pack or the page changing later must not send the list back here.
  }, [presets])
  const spotlight = usePresetSpotlight()
  const spotlit = spotlight === null ? undefined : presets.find(({ id }) => id === spotlight)
  useEffect(() => {
    if (spotlit) showSaved(spotlit)
    // Once, as soon as it is listed: after that the visitor can turn the page.
  }, [spotlit?.id])
  useEffect(() => {
    if (justSaved === null) return
    // In the one long list (the mobile sheet) it is scrolled to instead of paged to.
    if (list) gridRef.current?.querySelector('.preset-item--saved')?.scrollIntoView({ block: 'nearest' })
    const timer = setTimeout(() => setJustSaved(null), SAVED_FLASH_MS)
    return () => clearTimeout(timer)
  }, [justSaved, list])

  const changePage = useCallback((next: number) => {
    setPaging(true)
    setTimeout(() => {
      setPage(next)
      setPaging(false)
    }, 150)
  }, [])

  const selectPack = (pack: string): void => {
    setActivePack(pack)
    setPage(0)
    setPreviewMode(false)
    onPackSelect?.(pack === 'All' ? '' : pack)
  }

  const handlePresetClick = useCallback((preset: PresetMeta, event: PresetRetrieveEvent): void => {
    const locked = lockingPack(preset)
    const presetKey = preset.id ?? preset.name
    if (locked) {
      // One preview per preset per day; after that a click goes straight to the upgrade prompt.
      if (!trial.start({ key: presetKey, name: locked, show: () => retrieveConfigPreset(event) })) {
        requestUpgrade(premiumPackReason(resolveUserName(locked, userName)), 'premium pack')
        return
      }
      setTrialPresetKey(presetKey)
    } else {
      trial.cancel()
      setTrialPresetKey(null)
      void retrieveConfigPreset(event)
    }
    onSelect?.({ name: preset.name, label: preset.label, pack: preset.pack, isOwn: preset.isOwn, isBuiltIn: preset.isBuiltIn })
  }, [lockingPack, trial, retrieveConfigPreset, onSelect, requestUpgrade, userName])

  useEffect(() => {
    // Popped-out config windows render this component into a separate window.open()
    // document, so the listener must attach to that document rather than the global
    // one or hotkeys silently do nothing there.
    const ownerDocument = containerRef.current?.ownerDocument ?? document
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (ownerDocument.activeElement?.tagName === 'INPUT') return
      if (e.repeat) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (modalVisible) return
      const activeMeta = packMap.get(activePack)
      if (activeMeta?.isPremium && !activeMeta.isEntitled && !previewMode) return
      const hotkeyIndex = Number(e.key) - 1
      if (!Number.isInteger(hotkeyIndex) || hotkeyIndex < 0 || hotkeyIndex > 8) return
      const preset = visible[hotkeyIndex]
      if (!preset) return
      const event: PresetRetrieveEvent = {
        currentTarget: { dataset: { name: String(preset.name), id: preset.id ?? '' } },
      }
      handlePresetClick(preset, event)
    }
    ownerDocument.addEventListener('keydown', handleKeyDown)
    return () => ownerDocument.removeEventListener('keydown', handleKeyDown)
  }, [visible, activePack, previewMode, modalVisible, packMap, handlePresetClick])

  return (
    <>
      <div className={`flow-root${expanded ? ' -mx-[15px]' : ''}`}>
        <div className={`presets-container${expanded ? ' presets-container--expanded' : ''}`}>
          <div ref={containerRef} className='pack-tabs-row'>
            <div className='pack-tabs'>
              {packNames.map(pack => {
                const meta = packMap.get(pack)
                const isPremium = meta?.isPremium ?? false
                const inPack = pack === 'All' ? presets : presets.filter(p => packsOf(p).includes(pack))
                const usedLayers = packLayers(inPack.map(p => summaries.get(p)?.layers ?? []))
                return (
                  <button
                    key={pack}
                    className={`pack-tab${activePack === pack ? ' active' : ''}${isPremium ? ' pack-tab--premium' : ''}`}
                    onClick={() => selectPack(pack)}
                    {...info(describePack(inPack.length, usedLayers, isPremium), { layers: usedLayers, lead: resolveUserName(pack, userName) })}
                  >
                    {isPremium && <span className='premium-ring' aria-hidden />}
                    {resolveUserName(pack, userName)}
                  </button>
                )
              })}
            </div>
            {headerActions}
          </div>
          {betweenPacksAndPresets}
          <div className='presets-grid-wrap'>
            {(() => {
              const activeMeta = packMap.get(activePack)
              return activeMeta?.isPremium && !activeMeta.isEntitled && !previewMode ? (
                <div className='pack-premium-overlay'>
                  <span className='pack-premium-overlay-label'>✦ Premium</span>
                  <button className='pack-premium-overlay-btn' onClick={() => setPreviewMode(true)}>Preview</button>
                </div>
              ) : null
            })()}
            <div
              ref={gridRef}
              className={`presets-grid${expanded ? ' presets-grid--expanded' : ''}${list ? ' presets-grid--list' : ''}${paging ? ' paging' : ''}`}
              {...(list ? { 'data-sheet-scroll': 'list', 'data-more': moreBelow ? 'yes' : 'no' } : {})}
            >
              {visible.map((preset, index) => {
                const { id, name, label, sprite } = preset
                const event: PresetRetrieveEvent = {
                  currentTarget: { dataset: { name: String(name), id: id ?? '' } },
                }
                const isTrialing = trialPresetKey === (id ?? name) && secondsLeft !== null
                const isPremium = isPremiumPreset(preset)
                const hotkey = index < 9 ? index + 1 : null
                const summary = summaries.get(preset)
                return (
                  <button
                    key={id ?? name}
                    className={`preset-item${isPremium ? ' preset-item--premium' : ''}${justSaved === (id ?? name) ? ' preset-item--saved' : ''}`}
                    data-name={name}
                    data-id={id ?? ''}
                    {...(preset === spotlit && tourTarget('saved-preset'))}
                    onClick={() => handlePresetClick(preset, event)}
                    {...info(summary?.text || resolveUserName(label, userName), summary && {
                      layers: summary.layers.map(({ layer }) => layer),
                      lead: summary.text ? resolveUserName(label, userName) : undefined,
                      detail: summary.feel,
                    })}
                  >
                    {isPremium && <span className='premium-ring' aria-hidden />}
                    {hotkey !== null && <HotkeyBadge hotkey={String(hotkey)} corner />}
                    <span className='preset-preview'>
                      <PresetPicture source={summary?.picture} sprite={sprite} userSprite={userSprite} />
                      {summary?.paletteStrip && <span className='preset-palette' style={{ background: summary.paletteStrip }} aria-hidden />}
                    </span>
                    <span>{resolveUserName(label, userName)}</span>
                    {isTrialing && <span className='preset-trial-countdown'>{secondsLeft}</span>}
                  </button>
                )
              })}
            </div>
          </div>
          {!list && (
            <div className={`presets-pagination${totalPages > 1 ? '' : ' presets-pagination--hidden'}`}>
              <button
                className='pagination-arrow'
                onClick={() => changePage(page === 0 ? totalPages - 1 : page - 1)}
              >
                &#8592;
              </button>
              <span className='pagination-label'>{page + 1} / {totalPages}</span>
              <button
                className='pagination-arrow'
                onClick={() => changePage(page === totalPages - 1 ? 0 : page + 1)}
              >
                &#8594;
              </button>
            </div>
          )}
        </div>
      </div>
      {modalVisible && (
        <PremiumTrialModal
          name={resolveUserName(trialPackName, userName)}
          perk='unlock this pack and every built-in premium pack, including future ones'
          onDismiss={trial.dismiss}
          onSubscribe={() => {
            trial.dismiss()
            requestUpgrade(premiumPackReason(resolveUserName(trialPackName, userName)), 'preview end')
          }}
        />
      )}
    </>
  )
}

export const Presets = connectConfigActions(PresetsInner)
