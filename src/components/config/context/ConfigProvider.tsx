import React, { useState, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react'
import { perfProbe } from '../../../visualization/perf'
import { autoAreaOf, autoAreaValues, autoMode, withAllAutoAreas, withAutoArea } from '../../../automode'
import { configStore, presetBaselineStore } from './useConfigSelector'
import { peopleRegions, type RegionsHold } from '../../../visualization/person-mask'
import { peopleSourceKind, usesPeopleMask } from '../../../visualization/layers/plan'
import { layerUndoStore } from './layerUndoStore'
import { checkoutEnded, trackEvent } from '../../../analytics'
import { clipEvent, itemEvent, layerEvents } from '../../../tour/configEvents'
import { type TourEvent, tourEvents } from '../../../tour/tourEvents'
import axios from 'axios'
import { useAuth, useSession, useUser } from '@clerk/clerk-react'

import { type StoredConfig, type StoredShape, toStoredConfig } from '../../../config/storedConfig'
import { countPresetLoad, isKeepingPresetLoad } from '../../../config/presetLoads'
import { applyPresetStart, applyShape, currentStart } from '../../../config/presetStart'
import { bootConfig, bootPresetId, bootShape } from '../../../config/bootConfig'
import { isSignedInCookie, markOnboardingSeen } from '../../../utils/firstVisit'
import { micRequest } from '../../../audioanalysis/mic-request'
import { bootLoader } from '../../../loader'
import { PresetStart, normalizeParticleSpritesValue, readPreset } from '../../../config/loadedPreset'
import { AppConfig, BlendMode, ConfigItem, LayerId, LayerMeta, LayerRegion, LayerType, LayersConfigSection, configDefaults } from '../../../config/configDefaults'
import { addToStack, isTypeOn, moveInStack, readRemovable, removeFromStack, restoreToStack, setEnabledInStack } from '../../../config/layerStack'
import { particleConfig } from '../../../config/particle.config'
import { isLiveClip, LIVE_CLIP } from '../../../config/video.config'
import { tourLogo } from '../../../tour/tour'
import { isMadeBySession } from './flushPendingPreset'
import { type LiveLook, type TourSave, usePendingPreset } from './usePendingPreset'
import type { SavedAnswer } from './flushPendingPreset'
import { lookLoad } from './lookLoad'
import { getResolvedSpriteUrl, keepSprite, warmSpriteCache } from '../../../utils/spriteCache'
import {
  mergeUserSettings,
  readUserSettingsCache,
  updateUserSettingsCache,
  withLiveDefaults,
  writeUserSettingsCache,
} from '../../../utils/userSettingsCache'
import { toOutline } from '../../presets/presetSummary'
import { ApiPack, ApiPreset, isApiPreset, readPresetListCache, updatePresetListCache } from '../../../utils/presetListCache'
import { isCurrent, readCachedPresetBody, writeCachedPresetBody } from '../../../utils/presetBodyCache'
import { toLabel } from '../../../utils/presetLabel'
import { PRESET_LINK_PARAM, parsePresetLink, resolvePresetLink } from '../../../utils/presetLink'
import { FocusPoint, loadZoomFocus } from '../../../utils/zoomFocus'
import { persistClerkPhotoAsLogo } from '../../../utils/clerkPhotoLogo'
import { readGuestQuality, writeGuestQuality } from '../../../utils/guestQuality'
import {
  resolveUserParticle,
  resolveUserSprites,
  restoreUserReference,
  swapUserReference,
  USER_REFERENCE,
  UserReferenceContext,
  UserReferenceState,
} from '../../../utils/userReference'
import { setParticleCrossfadeDurationMs } from '../../../config/visualizer.config'
import { dropConfirmedSettings, isPermanentRejection, readWithRetry, timeoutForAttempt, withUnconfirmedSettings } from './readWithRetry'
import { API_REQUEST_TIMEOUT_MS, UserSettings, USER_SETTINGS_SAVE_DEBOUNCE_MS } from '../../../config/userSettings.config'
import { isValidBandSelection } from 'beatsense'
import { QUALITY_SETTING_DEFAULT } from '../../../config/quality.config'
import { CONTROLS_MODE_DEFAULT } from '../../../config/mobileControls.config'
import { getControlsMode, setControlsMode } from '../../mobile/controlsMode'
import { BillingStatus, Entitlements, PlanId, Usage } from '../../../config/plans.config'
import { qualityController } from '../../../visualization/quality-controller'
import { startupTimeline } from '../../../visualization/perf/startup'

export type PresetRetrieveEvent = {
  currentTarget: { dataset: { [key: string]: string | undefined } }
}

export type PresetMeta = {
  id?: string
  name: string
  label: string
  pack: string
  packs?: string[]
  sprite: string
  isOwn: boolean
  /** No owner: an admin can overwrite it. Absent in lists cached before it existed. */
  isBuiltIn?: boolean
  updatedAt?: string | null
  /** Its layers and their types, for describing it on hover (presetSummary.ts). Absent in lists cached before it existed. */
  outline?: Record<string, unknown>
}

export type PackMeta = {
  id: string
  name: string
  slug: string
  isPremium: boolean
  isOwn: boolean
  /** May use the pack's presets (creator, admin, later a subscriber). A premium pack is still marked premium either way. */
  isEntitled: boolean
}

type ApiMeResponse = {
  clerkId: string
  displayName: string
  settings: UserSettings
  isAdmin?: boolean
  entitlements?: Entitlements
  usage?: Usage
}

/** Set on the return from Stripe Checkout (BillingService's success and cancel URLs). */
const BILLING_RETURN_PARAM = 'billing'

/** Applies a loaded/patched settings value to the systems that poll it live outside React (crossfade duration, quality tier, on-screen controls, frequency-band HUD). */
const applyUserSettingsSideEffects = (settings: Partial<UserSettings>): void => {
  if (typeof settings.crossfadeDurationMs === 'number') {
    setParticleCrossfadeDurationMs(settings.crossfadeDurationMs)
  }
  if (settings.quality !== undefined) {
    qualityController.setSetting(settings.quality)
  }
  if (settings.onScreenControls !== undefined) {
    setControlsMode(settings.onScreenControls)
  }
  if (settings.hud?.enabledFreqBands && isValidBandSelection(settings.hud.enabledFreqBands)) {
    window.enabledFreqBands = [...settings.hud.enabledFreqBands]
  }
}

const toPresetMeta = (p: ApiPreset): PresetMeta => ({ ...p, label: toLabel(p.name) })

/** The default preset is configDefaults, so it is in the list even with no cache and no API. It has no id: it loads without a fetch. */
const DEFAULT_PRESET_META: PresetMeta = {
  name: 'default',
  label: toLabel('default'),
  pack: 'Essentials',
  sprite: configDefaults.particle.sprites.value[0] ?? 'fractaleye.png',
  isOwn: false,
}

export type ConfigSectionKey = 'user' | 'fractal' | 'audio' | 'effects' | 'color' | 'particle' | 'orbit' | 'logo' | 'people'

/** The sections that are a layer's own (video is not a plain section and resets through resetVideoClips). */
const SECTION_LAYER: Partial<Record<ConfigSectionKey, LayerType>> = { fractal: 'fractal', orbit: 'orbit', logo: 'logo' }

/** The clips the video layer should be playing: none while it is off or not in the stack. */
const effectiveClips = ({ layers, video }: AppConfig): string[] => (isTypeOn(layers, 'video') ? video.clips : [])

/** Has the video layer start or stop its clips when a whole look replaced the one with `before`. */
const tellVideoLayer = (before: readonly string[], after: readonly string[]): void => {
  if (before.length === after.length && before.every((clip, index) => clip === after[index])) return
  window.dispatchEvent(new CustomEvent('videoClipsRestored', { detail: { clips: after } }))
}

/** Tells the tour what the visitor did, when it is something the tour follows. */
const tellTour = (event: TourEvent | null): void => {
  if (event) tourEvents.emit(event)
}

/** Aims the logo's zoom at a point of its image. */
const withLogoFocus = (cfg: AppConfig, { x, y }: FocusPoint): AppConfig => ({
  ...cfg,
  logo: { ...cfg.logo, focusX: { ...cfg.logo.focusX, value: x }, focusY: { ...cfg.logo.focusY, value: y } },
})

/** Aims the logo's zoom at the point its current image suggests. */
const withSuggestedLogoFocus = async (cfg: AppConfig): Promise<AppConfig> => {
  const [sprite] = cfg.logo.sprite.value
  return sprite ? withLogoFocus(cfg, await loadZoomFocus(getResolvedSpriteUrl(sprite))) : cfg
}

/** The live `@user` stand-in for one sprite list, kept so it can be re-resolved when user data arrives and un-resolved on save. */
type ActiveUserReference = UserReferenceState & { presetFallback: string | undefined }

/** The sprite lists that can hold `@user`: the particle list and the logo layer's single-item list. */
export type UserReferenceSlot = 'particle' | 'logo'
type ActiveUserReferences = Partial<Record<UserReferenceSlot, ActiveUserReference>>

const USER_REFERENCE_SLOTS: UserReferenceSlot[] = ['particle', 'logo']

const slotSprites = (cfg: AppConfig, slot: UserReferenceSlot): string[] =>
  slot === 'particle' ? cfg.particle.sprites.value : cfg.logo.sprite.value

const withSlotSprites = (cfg: AppConfig, slot: UserReferenceSlot, value: string[]): AppConfig =>
  slot === 'particle'
    ? { ...cfg, particle: { ...cfg.particle, sprites: { ...cfg.particle.sprites, value } } }
    : { ...cfg, logo: { ...cfg.logo, sprite: { ...cfg.logo.sprite, value } } }

const userReferenceStandInOf = (cfg: AppConfig, active: ActiveUserReferences, slot: UserReferenceSlot): string | null => {
  const resolved = active[slot]?.resolved
  return resolved !== undefined && slotSprites(cfg, slot).includes(resolved) ? resolved : null
}

/** Resolves a normalized preset's `@user` references (particle and logo lists) against the current user (load time, never save time). */
const resolveUserReferenceIn = (
  cfg: AppConfig,
  context: UserReferenceContext,
): { config: AppConfig; active: ActiveUserReferences } => {
  let config = cfg
  const active: ActiveUserReferences = {}
  for (const slot of USER_REFERENCE_SLOTS) {
    const list = slotSprites(cfg, slot)
    const { sprites, reference } = resolveUserSprites(list, context)
    if (!reference) continue
    // The logo list holds one sprite with no sibling to fall back to, so its fallback is undefined and the chain ends at the app default.
    config = withSlotSprites(config, slot, slot === 'particle' ? normalizeParticleSpritesValue(sprites) : sprites)
    active[slot] = { ...reference, presetFallback: list.find(s => s !== USER_REFERENCE) }
  }
  return { config, active }
}

/**
 * Everything the config UI can do, and the lists it shows, but not the config itself: the config changes with every slider move, and a context value that
 * changes with it would re-render every component that reads the context. This value changes only when a list or a user setting does; read the config
 * with `useConfigSelector`, picking the slice the component draws.
 */
export type ConfigContextValue = {
  updateConfigItem: (category: string, item: string, value: string | boolean | number) => void
  /** The root Auto switch: every Auto area on or off at once. A single area is `updateConfigItem('auto', area, on)`. */
  setAllAuto: (on: boolean) => void
  updateVideoClips: (clips: string[]) => void
  /** Switches the video layer between the camera (`realtime`) and the clips that were on before it (the C hotkey and the realtime row). */
  toggleLiveVideo: () => void
  updateParticleSprites: (sprites: string[]) => Promise<void>
  updateLogoSprite: (sprite: string) => Promise<void>
  /** Admin tool: puts `@user` in a sprite list. It renders as the viewer's own logo and is restored to the sentinel on save. */
  applyUserReference: (slot: UserReferenceSlot) => Promise<void>
  /** Drops the live `@user` reference so the stand-in saves as a plain sprite; with `remove`, also takes the stand-in out of the particle list. */
  releaseUserReference: (slot: UserReferenceSlot, options?: { remove?: boolean }) => Promise<void>
  /** Per slot: the live `@user` stand-in URL while it is still in the list, else null. The pickers draw it as a literal "@user" square. */
  userReferenceStandIn: Record<UserReferenceSlot, string | null>
  /** Sets one of the Color section's list items: the chosen palette (one id) or the custom palette's colors. */
  updateColorList: (item: 'palette' | 'customStops', values: string[]) => void
  /** Adds a layer of this type at the front, on, as it last was this session (or the defaults). False when the stack already has one. */
  addLayer: (type: LayerType) => boolean
  /** Takes a layer out of the stack; its values stay for the next time it is added. Offers an Undo for a few seconds (layerUndoStore.ts). */
  removeLayer: (id: LayerId) => void
  /** Puts the last removed layer back where it was, while its Undo lasts. */
  undoRemoveLayer: () => void
  /** Switches a layer on or off in place. Switching on a type that is not in the stack brings it in where the default order has it. */
  setLayerEnabled: (id: LayerId, enabled: boolean) => void
  setLayerOpacity: (id: LayerId, opacity: number) => void
  setLayerBlendMode: (id: LayerId, blendMode: BlendMode) => void
  setLayerRegion: (id: LayerId, region: LayerRegion) => void
  moveLayer: (id: LayerId, toIndex: number) => void
  retrieveConfigPreset: (event: PresetRetrieveEvent) => Promise<void>
  /** The live config, the reset baseline and the active preset, to put back with `revertConfig` (the premium preview's way out). */
  snapshotConfig: () => ConfigSnapshot
  revertConfig: (snapshot: ConfigSnapshot) => void
  resetConfig: () => void
  /** Restore one item to the value it had when the active preset loaded (or was last saved). */
  resetConfigItem: (category: ConfigSectionKey, item: string) => void
  /** Restore a whole section to the active preset's loaded values. */
  resetConfigSection: (category: ConfigSectionKey) => Promise<void>
  /** Restore the video clip list to the active preset's loaded clips (video is not a plain config section). */
  resetVideoClips: () => void
  savePreset: (name: string, pack: string, force?: boolean) => Promise<void>
  /** The look from the end of the tour, on its way to an account. */
  tourSave: TourSave
  isSignedIn: boolean
  /** `isSignedIn`, but until Clerk has loaded, whether its cookie says somebody is. */
  isMaybeSignedIn: boolean
  currentUserId: string | null
  getToken: () => Promise<string | null>
  presets: PresetMeta[]
  packs: PackMeta[]
  userSettings: UserSettings | null
  /** From `/api/me`. Only hides admin-only UI; the server enforces it on save. False until the load lands or when signed out. */
  isAdmin: boolean
  /** From `/api/me`: the plan's quotas and features, and what the viewer has used. Null signed out or until it loads. Locks only; the server enforces. */
  entitlements: Entitlements | null
  usage: Usage | null
  /** Re-reads the plan, quotas and usage (after an upload, or a refused create), and the pack list when the plan changed. */
  refreshAccount: () => void
  /** The viewer's resolved `@user` sprite (logo, else display name, else app default), for preset list thumbnails. */
  userSprite: string
  /** The viewer's display name, or null (signed out, or none set). Resolves `@user` in pack and preset names for display. */
  userName: string | null
  updateUserSettings: (patch: Partial<UserSettings>) => void
}

export const ConfigContext = React.createContext<ConfigContextValue | undefined>(undefined)

/** The actions and lists, without the config (so it does not re-render when the config changes). */
export const useConfigContext = (): ConfigContextValue => {
  const context = useContext(ConfigContext)
  if (!context) throw new Error('useConfigContext needs a ConfigProvider above it')
  return context
}

/** Gives a component the context (actions and lists) as props. Config changes do not re-render it: it reads the slice it draws with `useConfigSelector`. */
/** What a premium preview puts back when it ends: the config, its reset baseline and which preset it came from. */
export type ConfigSnapshot = {
  config: AppConfig
  baseline: AppConfig
  /** The baseline's fractal shape picked by hand, which its config does not hold. */
  baselineShape: StoredShape | null
  presetId: string | null
  start: PresetStart
  /** Which of the config's sprites stand in for `@user`, so a save after the revert still stores the reference. */
  userReferences: ActiveUserReferences
}

export const connectConfigActions = <P extends Partial<ConfigContextValue>>(WrappedComponent: React.ComponentType<P>) =>
  (props: Omit<P, keyof ConfigContextValue>): React.ReactElement => {
    const context = useContext(ConfigContext)
    return <WrappedComponent {...({ ...props, ...context } as unknown as P)} />
  }

export const ConfigProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const { getToken } = useAuth()
  const { isSignedIn, isLoaded, user } = useUser()
  const { session } = useSession()
  // Who the preset and pack lists belong to; null is signed out. Only meaningful once Clerk has loaded.
  const viewerId = isSignedIn ? (user?.id ?? null) : null

  // configDefaults is the default look (every layer on), so the first frame needs nothing from the API.
  const [config, setConfig] = useState<AppConfig>(() => {
    // The same object the visuals started on (main.ts runs before the UI mounts).
    const initial = bootConfig()
    window.config = initial
    configStore.set(initial)
    presetBaselineStore.set(initial)
    return initial
  })
  // The store the config UI reads follows what has been committed. The provider itself still re-renders on a change, but its children are the same
  // elements and the context value below does not change, so only the components that read a slice that changed render again.
  useLayoutEffect(() => {
    configStore.set(config)
  }, [config])
  // Auto follows the config's `auto` section: a preset, the Auto switches and taking an area over all change it there.
  useLayoutEffect(() => {
    autoMode.setAreas(autoAreaValues(config.auto))
  }, [config.auto])

  // The preset the live config was loaded from (null for the default look). Sent with a save so the server can refuse one from a premium preview.
  // A shared link's preset the visuals already booted on (main.ts) counts as loaded.
  const activePresetIdRef = useRef<string | null>(bootPresetId())
  // The reset baseline's fractal shape picked by hand, which presetBaselineStore's config does not hold. Null when it is on the slider's path.
  const baselineShapeRef = useRef<StoredShape | null>(bootShape())

  const [presetList, setPresetList] = useState<PresetMeta[]>([])
  const presetListRef = useRef(presetList)
  presetListRef.current = presetList
  const [packList, setPackList] = useState<PackMeta[]>([])
  const [userSettings, setUserSettings] = useState<UserSettings | null>(null)
  const [displayName, setDisplayName] = useState<string | null>(null)
  const [isAdmin, setIsAdmin] = useState(false)
  const [entitlements, setEntitlements] = useState<Entitlements | null>(null)
  const [usage, setUsage] = useState<Usage | null>(null)
  // Bumped to re-read the account (plan, quotas, usage) and the pack list, whose entitlement follows the plan.
  const [accountVersion, refreshAccount] = useReducer((n: number) => n + 1, 0)
  // Bumped to re-read the preset list, for a preset saved while the first read of a new account was out.
  const [presetsVersion, refreshPresets] = useReducer((n: number) => n + 1, 0)
  const userContext: UserReferenceContext = { logoParticle: userSettings?.logoParticle, displayName }
  // What `@user` looks like for this viewer with no preset fallback; preset list thumbnails use it.
  const userSprite = useMemo(
    () => resolveUserParticle({ logoParticle: userSettings?.logoParticle, displayName }, undefined),
    [userSettings?.logoParticle, displayName],
  )
  const userContextRef = useRef(userContext)
  userContextRef.current = userContext
  const activeUserReferenceRef = useRef<ActiveUserReferences>({})
  // The reference lives in a ref; releasing one changes no config, so this nudges the selected state to re-read it.
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  const clerkPhotoAttemptedForRef = useRef<string | null>(null)
  const pendingSettingsPatchRef = useRef<Partial<UserSettings>>({})
  // Edits the server has not confirmed: set with the pending patch, cleared only once its PATCH succeeds.
  const unconfirmedSettingsRef = useRef<Partial<UserSettings>>({})
  // Edits whose PATCH succeeded, with when it returned. A /api/me read the server answered before that PATCH landed can arrive after
  // it, so such a read still has these laid over it.
  const confirmedSettingsRef = useRef<{ patch: Partial<UserSettings>, at: number }[]>([])
  const settingsSaveTimerRef = useRef<number | null>(null)
  // Whose settings are applied: null is signed out, undefined is before Clerk has loaded.
  const settingsViewerRef = useRef<string | null | undefined>(undefined)

  useEffect(() => {
    void warmSpriteCache(window.config.particle.sprites.value)
  }, [])

  // Shows the last lists this viewer saw while the live fetch is out. Another viewer's lists are never shown, so a viewer
  // change starts empty. Declared before the fetches below so a fetch that lands later wins.
  useEffect(() => {
    if (!isLoaded) return
    const cached = readPresetListCache(viewerId)
    setPresetList(cached ? cached.presets.map(toPresetMeta) : [])
    setPackList(cached ? cached.packs : [])
  }, [isLoaded, viewerId])

  useEffect(() => {
    if (!isLoaded) return undefined
    let cancelled = false
    void readWithRetry(
      async attempt => {
        const token = await getToken()
        const { data } = await axios.get<ApiPreset[]>('/api/presets', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          timeout: timeoutForAttempt(attempt),
        })
        return data
      },
      data => {
        startupTimeline.mark('presets')
        setPresetList(data.map(toPresetMeta))
        updatePresetListCache(viewerId, { presets: data })
      },
      err => {
        console.error('Failed to load presets from API, keeping the cached list and retrying', err)
        setPresetList(prev => (prev.length > 0 ? prev : [DEFAULT_PRESET_META]))
      },
      () => cancelled,
    )
    return () => { cancelled = true }
  }, [getToken, isLoaded, viewerId, presetsVersion])

  useEffect(() => {
    if (!isLoaded) return undefined
    let cancelled = false
    void readWithRetry(
      async attempt => {
        const token = await getToken()
        const { data } = await axios.get<ApiPack[]>('/api/packs', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          timeout: timeoutForAttempt(attempt),
        })
        return data
      },
      data => {
        setPackList(data)
        updatePresetListCache(viewerId, { packs: data })
      },
      err => console.error('Failed to load packs, keeping the cached list and retrying', err),
      () => cancelled,
    )
    return () => { cancelled = true }
  }, [getToken, isLoaded, viewerId, accountVersion])

  // Applies the viewer's last known settings while /api/me is out, and keeps them if it fails. When the viewer changes, the last one's
  // settings go first, unsaved and unconfirmed edits included: edits belong to the viewer who made them, so one account's are never
  // saved to or laid over another's. Declared before the guest settings and the /api/me load below, which build on it.
  useEffect(() => {
    if (!isLoaded || settingsViewerRef.current === viewerId) return
    const viewerChanged = settingsViewerRef.current !== undefined
    settingsViewerRef.current = viewerId
    if (viewerChanged) {
      if (settingsSaveTimerRef.current) window.clearTimeout(settingsSaveTimerRef.current)
      settingsSaveTimerRef.current = null
      pendingSettingsPatchRef.current = {}
      unconfirmedSettingsRef.current = {}
      confirmedSettingsRef.current = []
      setUserSettings(null)
      setDisplayName(null)
      applyUserSettingsSideEffects(withLiveDefaults({}))
    }
    const cached = viewerId ? readUserSettingsCache(viewerId) : null
    if (!cached) return
    setUserSettings(cached)
    applyUserSettingsSideEffects(withLiveDefaults(cached))
  }, [isLoaded, viewerId])

  // Keeps the viewer's logo in the sprite cache whether or not the active preset shows it, so the next boot has it offline. It never
  // evicts: a preset still loading has sprites this effect cannot see.
  const logoParticle = userSettings?.logoParticle
  useEffect(() => {
    keepSprite(logoParticle ?? null)
    if (!logoParticle) return
    void warmSpriteCache([logoParticle], { evict: false })
  }, [logoParticle])

  // Signed out, the quality setting a guest picked in this browser applies (see guestQuality). Signed in, the account's setting (or Auto)
  // is applied when /api/me loads below, so it takes precedence.
  // The on-screen controls mode is already applied from this browser's last mode (see storedControlsMode); a guest's settings show it.
  useEffect(() => {
    if (!isLoaded || isSignedIn) return
    const onScreenControls = getControlsMode()
    setUserSettings(prev => ({ ...prev, onScreenControls }))
    const quality = readGuestQuality()
    if (!quality) return
    setUserSettings(prev => ({ ...prev, quality }))
    applyUserSettingsSideEffects({ quality })
  }, [isLoaded, isSignedIn])

  // Signed in after all, though Clerk's cookie did not say so at startup: never a first visit, so the landing goes and the microphone stops waiting for it.
  useEffect(() => {
    if (!isSignedIn) return
    markOnboardingSeen('account')
    // Only the landing: a shared preset's loading screen stays until its people are ready.
    if (bootLoader.isLanding()) bootLoader.dismiss()
    micRequest.startIfWaiting()
  }, [isSignedIn])

  // PATCHes the settings of the viewer who edited them. They leave the unconfirmed edits only once the server has confirmed them, and
  // then stay laid over any /api/me read that started before the PATCH returned.
  const saveSettingsPatch = useCallback(async (userId: string, patch: Partial<UserSettings>): Promise<void> => {
    try {
      const token = await getToken()
      // A viewer change since the save was queued already dropped these edits; they must not reach another account.
      if (settingsViewerRef.current !== userId) return
      if (!token) {
        unconfirmedSettingsRef.current = dropConfirmedSettings(unconfirmedSettingsRef.current, patch)
        return
      }
      await axios.patch('/api/me', patch, { headers: { Authorization: `Bearer ${token}` } })
      if (settingsViewerRef.current !== userId) return
      unconfirmedSettingsRef.current = dropConfirmedSettings(unconfirmedSettingsRef.current, patch)
      confirmedSettingsRef.current = [...confirmedSettingsRef.current, { patch, at: Date.now() }]
    } catch (err) {
      console.error('Failed to save user settings', err)
      // The server rejected these values for good (not an auth or server failure): drop them, or every later /api/me read would
      // still lay them over what the server has.
      if (isPermanentRejection(err) && settingsViewerRef.current === userId) {
        unconfirmedSettingsRef.current = dropConfirmedSettings(unconfirmedSettingsRef.current, patch)
      }
    }
  }, [getToken])

  // Lazy-creates/fetches the app-data user doc. Independent of the preset/pack loads above:
  // a timeout or 5xx here must never block preset/pack data or the bundled-preset fallback.
  useEffect(() => {
    if (!viewerId) return
    let cancelled = false
    let readStartedAt = 0
    void readWithRetry(
      async attempt => {
        readStartedAt = Date.now()
        const token = await getToken()
        if (!token) return null
        const { data } = await axios.get<ApiMeResponse>('/api/me', {
          headers: { Authorization: `Bearer ${token}` },
          timeout: timeoutForAttempt(attempt),
        })
        return { data, token }
      },
      result => {
        if (!result) return
        const { data, token } = result
        // The server wins over the cached copy: an edit from an earlier session that never reached the server has no timestamp to
        // compare with another device's newer save, so it is dropped instead of replayed over it. Only this session's edits are kept:
        // the load can land after the viewer changed a setting the server has not confirmed yet (waiting on its debounced save, or
        // its PATCH still out), on any attempt.
        // A PATCH that returned after this read started may have landed after the server answered it, so those edits stay laid over too.
        confirmedSettingsRef.current = confirmedSettingsRef.current.filter(({ at }) => at >= readStartedAt)
        const confirmed = confirmedSettingsRef.current.reduce(
          (acc, { patch }) => withUnconfirmedSettings(acc, patch),
          data.settings,
        )
        const settings = withUnconfirmedSettings(confirmed, unconfirmedSettingsRef.current)
        setUserSettings(settings)
        // Replaces the cached copy, so the next boot starts from what the server has.
        writeUserSettingsCache(viewerId, settings)
        setDisplayName(data.displayName || null)
        setIsAdmin(data.isAdmin === true)
        setEntitlements(data.entitlements ?? null)
        setUsage(data.usage ?? null)
        // A full load without a saved quality is Auto (and without a saved controls mode, Full), so a new account does not inherit
        // what the last one set.
        applyUserSettingsSideEffects({
          ...withLiveDefaults(settings),
          quality: settings.quality ?? QUALITY_SETTING_DEFAULT,
          onScreenControls: settings.onScreenControls ?? CONTROLS_MODE_DEFAULT,
        })

        // Only when no logo is set yet: persist a sprite-processed copy of the Clerk social photo as the
        // user's logoParticle, so the `@user` resolver's per-user-settings rung already covers it.
        if (settings.logoParticle || clerkPhotoAttemptedForRef.current === user?.id || !user?.hasImage) return
        clerkPhotoAttemptedForRef.current = user.id
        void persistClerkPhotoAsLogo(user.imageUrl, token).then(url => {
          if (cancelled || !url || userContextRef.current.logoParticle) return
          updateUserSettings({ logoParticle: url })
        }).catch((err: unknown) => console.error('Failed to save the Clerk photo as the logo', err))
      },
      err => console.error('Failed to load /api/me, retrying', err),
      () => cancelled,
    )
    return () => { cancelled = true }
  }, [viewerId, getToken])

  // Signed out there is no plan: drop the last viewer's, so a lock never shows another account's numbers.
  useEffect(() => {
    if (isSignedIn) return
    setEntitlements(null)
    setUsage(null)
  }, [isSignedIn])

  // A refresh re-reads only the account fields. The full load above also applies settings, which would undo a settings
  // change still waiting on its debounced save.
  useEffect(() => {
    if (!isSignedIn || accountVersion === 0) return
    let cancelled = false
    void readWithRetry(
      async attempt => {
        const token = await getToken()
        if (!token) return null
        const { data } = await axios.get<ApiMeResponse>('/api/me', {
          headers: { Authorization: `Bearer ${token}` },
          timeout: timeoutForAttempt(attempt),
        })
        return data
      },
      data => {
        if (!data) return
        setIsAdmin(data.isAdmin === true)
        setEntitlements(data.entitlements ?? null)
        setUsage(data.usage ?? null)
      },
      err => console.error('Failed to refresh /api/me, retrying', err),
      () => cancelled,
    )
    return () => { cancelled = true }
  }, [isSignedIn, getToken, accountVersion])

  // Back from Stripe Checkout: the webhook may not have landed yet, so ask the billing endpoint, which reconciles with Stripe,
  // then re-read the plan and the packs it unlocks. The success redirect itself grants nothing.
  useEffect(() => {
    if (!isSignedIn) return
    const url = new URL(window.location.href)
    const billingReturn = url.searchParams.get(BILLING_RETURN_PARAM)
    if (billingReturn === null) return
    url.searchParams.delete(BILLING_RETURN_PARAM)
    window.history.replaceState(window.history.state, '', url.toString())
    const readPlan = async (): Promise<PlanId | null> => {
      const token = await getToken()
      if (!token) return null
      return (await axios.get<BillingStatus>('/api/billing', { headers: { Authorization: `Bearer ${token}` } })).data.plan
    }
    const reconcile = async (): Promise<void> => {
      try {
        trackEvent(checkoutEnded(billingReturn, await readPlan()))
      } catch (err) {
        trackEvent(checkoutEnded(billingReturn, null))
        console.error('Failed to reconcile billing after Checkout', err)
      }
      refreshAccount()
    }
    void reconcile()
  }, [isSignedIn, getToken])

  useEffect(() => {
    return () => {
      if (settingsSaveTimerRef.current) window.clearTimeout(settingsSaveTimerRef.current)
    }
  }, [])

  // Applies a settings patch (crossfade duration slider, logo upload, HUD band toggle) locally
  // and to the systems that poll it live (see applyUserSettingsSideEffects) immediately, then
  // debounces the actual PATCH so a slider drag or rapid HUD clicks collapse into one request.
  // Skips the network write when signed out -- settings require a user doc (see meHandler) --
  // but still applies local/side-effect state so the same controls keep working client-only,
  // same as every other config control in this file.
  const updateUserSettings = useCallback((patch: Partial<UserSettings>) => {
    // A logo upload started by a viewer who has since signed out must not land in the next one's settings.
    if (viewerId && settingsViewerRef.current !== viewerId) return
    setUserSettings(prev => mergeUserSettings(prev, patch))
    applyUserSettingsSideEffects(patch)

    // Signed out there is no account to save to; the quality setting is remembered in this browser instead (the controls mode
    // always is, by applyUserSettingsSideEffects).
    if (!viewerId) {
      if (patch.quality) writeGuestQuality(patch.quality)
      return
    }

    // Written through before the save, so an edit whose save fails is still there on the next load (until /api/me answers).
    updateUserSettingsCache(viewerId, patch)
    pendingSettingsPatchRef.current = mergeUserSettings(pendingSettingsPatchRef.current, patch)
    unconfirmedSettingsRef.current = mergeUserSettings(unconfirmedSettingsRef.current, patch)

    if (settingsSaveTimerRef.current) window.clearTimeout(settingsSaveTimerRef.current)
    settingsSaveTimerRef.current = window.setTimeout(() => {
      settingsSaveTimerRef.current = null
      const toSave = pendingSettingsPatchRef.current
      pendingSettingsPatchRef.current = {}
      void saveSettingsPatch(viewerId, toSave)
    }, USER_SETTINGS_SAVE_DEBOUNCE_MS)
  }, [viewerId, saveSettingsPatch])

  // Clerk's own "Manage account > Profile" avatar uploader talks to Clerk directly and never touches our settings, so the
  // saved logoParticle would stay on the old photo. When the Clerk image changes mid-session, run the new one through the
  // same sprite processing and save it as the logo. The first value seen is only recorded: the load effect above owns the
  // initial sync, and a custom logo uploaded elsewhere must not be replaced just because the app reloaded.
  const seenClerkImageRef = useRef<{ userId: string, imageUrl: string } | null>(null)
  useEffect(() => {
    if (!isSignedIn || !user) {
      seenClerkImageRef.current = null
      return
    }
    const seen = seenClerkImageRef.current
    seenClerkImageRef.current = { userId: user.id, imageUrl: user.imageUrl }
    if (!seen || seen.userId !== user.id || seen.imageUrl === user.imageUrl || !user.hasImage) return

    const sync = async (): Promise<void> => {
      const token = await getToken()
      if (!token) return
      const url = await persistClerkPhotoAsLogo(user.imageUrl, token)
      if (url) updateUserSettings({ logoParticle: url })
    }
    void sync()
  }, [isSignedIn, user?.id, user?.imageUrl, user?.hasImage, getToken, updateUserSettings])

  const updateConfigItem = useCallback((category: string, item: string, value: string | boolean | number) => {
    const parsed = typeof value === 'string' ? parseFloat(value) : value
    const parsedValue = typeof parsed === 'number' && isNaN(parsed) ? value : parsed
    // Changing something an Auto area is steering is taking that area over.
    const takenArea = autoAreaOf(category, item)

    // Measured against the pop-out window's next commit (see ExternalWindowBridge): how long a change takes to show in the config window.
    perfProbe.stamp('config.change')
    setConfig((prev) => {
      // category/item are dynamic DOM input `name` attributes, not statically known keys of AppConfig
      const sections = prev as unknown as Record<string, Record<string, ConfigItem>>
      const updated: AppConfig = {
        ...prev,
        [category]: {
          ...sections[category],
          [item]: {
            ...sections[category]?.[item],
            value: parsedValue
          }
        }
      }
      // Reversing the palette flips the whole range bar, so its handles flip with it and keep the same colors selected.
      const flipsRange = category === 'color' && item === 'paletteReverse' && typeof parsedValue === 'boolean' && parsedValue !== prev.color.paletteReverse.value
      const next: AppConfig = flipsRange
        ? {
          ...updated,
          color: {
            ...updated.color,
            rangeStart: { ...updated.color.rangeStart, value: Math.round((1 - prev.color.rangeEnd.value) * 1000) / 1000 },
            rangeEnd: { ...updated.color.rangeEnd, value: Math.round((1 - prev.color.rangeStart.value) * 1000) / 1000 },
          },
        }
        : updated
      const final = takenArea ? withAutoArea(next, takenArea, false) : next
      window.config = final
      return final
    })
    tellTour(itemEvent(category, item, parsedValue))
  }, [])

  /** The root Auto switch: every area on or every area off. */
  const setAllAuto = useCallback((on: boolean) => {
    setConfig((prev) => {
      const next = withAllAutoAreas(prev, on)
      window.config = next
      return next
    })
  }, [])

  const updateParticleSprites = useCallback(async (sprites: string[]) => {
    const { sprites_MIN: spritesMin, sprites_MAX: spritesMax } = particleConfig
    const deduped = [...new Set(sprites)].slice(0, spritesMax)
    let next = deduped
    if (next.length < spritesMin) {
      const pad = configDefaults.particle.sprites.value[0] ?? 'fractaleye.png'
      next = [...next, ...Array(spritesMin - next.length).fill(pad)].slice(0, spritesMax)
    }
    // Wait for the cache to warm before the particle system rebuild (triggered by the
    // window.config write below) can fire on the next frame -- otherwise a not-yet-cached
    // sprite races a cold cross-origin TextureLoader load against this same fetch.
    await warmSpriteCache(next)
    setConfig((prev) => {
      const n = {
        ...prev,
        particle: {
          ...prev.particle,
          sprites: {
            ...prev.particle.sprites,
            value: next,
          },
        },
      } as AppConfig
      window.config = n
      return n
    })
  }, [])

  const updateColorList = useCallback((item: 'palette' | 'customStops', values: string[]) => {
    setConfig((prev) => {
      const n: AppConfig = { ...prev, color: { ...prev.color, [item]: { ...prev.color[item], value: values } } }
      window.config = n
      return n
    })
    if (item === 'palette') tellTour({ type: 'pick', pick: 'palette' })
  }, [])

  const updateLogoSprite = useCallback(async (sprite: string) => {
    const chosen = sprite || configDefaults.logo.sprite.value[0] || ''
    await warmSpriteCache([chosen])
    // Picking a logo aims its zoom at the point the image suggests; the pad's dot adjusts it from there, and a saved preset keeps what was set.
    const focus = await loadZoomFocus(getResolvedSpriteUrl(chosen))
    setConfig((prev) => {
      const n = withLogoFocus(
        { ...prev, logo: { ...prev.logo, sprite: { ...prev.logo.sprite, value: [chosen] } } },
        focus,
      )
      window.config = n
      return n
    })
    tellTour({ type: 'pick', pick: 'logo' })
  }, [])

  const applyUserReference = useCallback(async (slot: UserReferenceSlot): Promise<void> => {
    const current = slotSprites(window.config, slot)
    const others = current.filter(s => s !== USER_REFERENCE)
    const { sprites, reference } = resolveUserSprites(slot === 'particle' ? [...others, USER_REFERENCE] : [USER_REFERENCE], userContextRef.current)
    if (!reference) return
    activeUserReferenceRef.current = {
      ...activeUserReferenceRef.current,
      [slot]: { ...reference, presetFallback: slot === 'particle' ? others[0] : undefined },
    }
    if (slot === 'particle') await updateParticleSprites(sprites)
    else await updateLogoSprite(sprites[0] ?? '')
  }, [updateParticleSprites, updateLogoSprite])

  const releaseUserReference = useCallback(async (slot: UserReferenceSlot, { remove = false }: { remove?: boolean } = {}): Promise<void> => {
    const reference = activeUserReferenceRef.current[slot]
    if (!reference) return
    activeUserReferenceRef.current = { ...activeUserReferenceRef.current, [slot]: undefined }
    const current = slotSprites(window.config, slot)
    if (remove && slot === 'particle' && current.length > particleConfig.sprites_MIN) {
      await updateParticleSprites(current.filter(s => s !== reference.resolved))
      return
    }
    rerender()
  }, [updateParticleSprites])

  // Reads window.config (kept in sync with state), so what changed is known here and the video layer hears about its clips at once.
  const changeLayers = useCallback((change: (current: LayersConfigSection) => LayersConfigSection): void => {
    const prev = window.config
    const layers = change(prev.layers)
    if (layers === prev.layers) return
    const next: AppConfig = { ...prev, layers }
    window.config = next
    setConfig(next)
    if (isTypeOn(prev.layers, 'video') !== isTypeOn(layers, 'video')) {
      window.dispatchEvent(new CustomEvent('videoClipsRestored', { detail: { clips: effectiveClips(next) } }))
    }
    // Every switch comes through here: the hotkeys, the dock, the headers, adding, removing and Undo.
    layerEvents(prev.layers, layers).forEach(tellTour)
  }, [])

  const addLayer = useCallback((type: LayerType): boolean => {
    const added = addToStack(window.config.layers, type)
    if (!added) return false
    changeLayers(() => added)
    return true
  }, [changeLayers])

  const removeLayer = useCallback((id: LayerId): void => {
    const removed = readRemovable(window.config.layers, id)
    if (!removed) return
    changeLayers((layers) => removeFromStack(layers, id))
    layerUndoStore.offer(removed)
  }, [changeLayers])

  const undoRemoveLayer = useCallback((): void => {
    const removed = layerUndoStore.take()
    if (removed) changeLayers((layers) => restoreToStack(layers, removed))
  }, [changeLayers])

  const setLayerEnabled = useCallback(
    (id: LayerId, enabled: boolean): void => changeLayers((layers) => setEnabledInStack(layers, id, enabled)),
    [changeLayers],
  )

  // Bridge for main.ts's hotkeys (layer toggles, the shockwave switch), which live outside the React tree.
  useEffect(() => {
    window.setLayerEnabled = setLayerEnabled
    window.updateConfigItem = updateConfigItem
    return () => {
      delete window.setLayerEnabled
      delete window.updateConfigItem
    }
  }, [setLayerEnabled, updateConfigItem])

  // Committed as values through changeLayers, not queued updaters, so window.config holds each change before the next one reads it.
  const changeLayerMeta = useCallback((id: LayerId, change: (layer: LayerMeta) => LayerMeta): void => {
    changeLayers((layers) => {
      const layer = layers.meta[id]
      if (!layer) return layers
      const next = change(layer)
      return next === layer ? layers : { ...layers, meta: { ...layers.meta, [id]: next } }
    })
  }, [changeLayers])

  const setLayerOpacity = useCallback((id: LayerId, opacity: number) => {
    changeLayerMeta(id, (layer) => {
      const value = Math.min(Math.max(opacity, layer.opacity.min), layer.opacity.max)
      return { ...layer, opacity: { ...layer.opacity, value } }
    })
  }, [changeLayerMeta])

  const setLayerBlendMode = useCallback((id: LayerId, blendMode: BlendMode) => {
    changeLayerMeta(id, (layer) => (layer.blendMode === blendMode ? layer : { ...layer, blendMode }))
  }, [changeLayerMeta])

  const setLayerRegion = useCallback((id: LayerId, region: LayerRegion) => {
    changeLayerMeta(id, (layer) => (layer.region === region ? layer : { ...layer, region }))
    tellTour({ type: 'pick', pick: 'region' })
  }, [changeLayerMeta])

  // Bridges for setting a layer's region and opacity from a script (scripts/bench).
  useEffect(() => {
    window.setLayerRegion = setLayerRegion
    window.setLayerOpacity = setLayerOpacity
    return () => {
      delete window.setLayerRegion
      delete window.setLayerOpacity
    }
  }, [setLayerRegion, setLayerOpacity])

  const moveLayer = useCallback(
    (id: LayerId, toIndex: number): void => changeLayers((layers) => moveInStack(layers, id, toIndex)),
    [changeLayers],
  )

  // Writes window.config at once, so a layer change committed as a value later in the same task carries the clips. State takes them
  // through an updater, so a change still queued ahead of this one is kept.
  const updateVideoClips = useCallback((clips: string[]) => {
    const withClips = (current: AppConfig): AppConfig => {
      let video = { ...current.video, clips }
      if (clips.length === 0) {
        video = { ...video, index: 0 }
      } else if (video.index >= clips.length) {
        video = { ...video, index: clips.length - 1 }
      }
      return { ...current, video }
    }
    const prev = window.config
    window.config = withClips(prev)
    setConfig((queued) => {
      // A queued change writes window.config without these clips as it runs, so they go back on here.
      window.config = withClips(window.config)
      return withClips(queued)
    })
    tellTour(clipEvent(clips))
    // Only (re)create or tear down the video element when clips go on/off, and only while the video layer is
    // enabled (a disabled layer has no element). Dispatching on every checkbox change would restart playback.
    if (!isTypeOn(prev.layers, 'video')) return
    const hadClips = prev.video.clips.length > 0
    const hasClips = clips.length > 0
    if (!hadClips && hasClips) {
      window.dispatchEvent(new CustomEvent('videoClipsRestored', { detail: { clips } }))
    } else if (hadClips && !hasClips) {
      window.dispatchEvent(new CustomEvent('videoClipsRestored', { detail: { clips: [] } }))
    } else if (hadClips && hasClips) {
      // The list changed while playing: let the layer fade away from a clip that was just unselected.
      window.dispatchEvent(new CustomEvent('videoClipsChanged', { detail: { clips } }))
    }
  }, [])

  // The clips that were on before the camera took over, so switching back brings them back (the preset's default clips when the camera came with a preset).
  const clipsBeforeLiveRef = useRef<string[]>([])

  const toggleLiveVideo = useCallback((): void => {
    const prev = window.config
    if (prev.video.clips.some(isLiveClip)) {
      const restored = clipsBeforeLiveRef.current.length ? clipsBeforeLiveRef.current : configDefaults.video.clips
      // Also how a camera that is blocked turns itself back off: the clips coming back are nobody's pick.
      tourEvents.mute(() => updateVideoClips([...restored]))
      return
    }
    clipsBeforeLiveRef.current = prev.video.clips
    if (isTypeOn(prev.layers, 'video')) {
      updateVideoClips([LIVE_CLIP])
      return
    }
    // Asking for the camera with the video layer off turns the layer on too, in one change so the clips and the switch agree.
    const next: AppConfig = {
      ...prev,
      video: { ...prev.video, clips: [LIVE_CLIP], index: 0 },
      layers: setEnabledInStack(prev.layers, 'video', true),
    }
    window.config = next
    setConfig(next)
    window.dispatchEvent(new CustomEvent('videoClipsRestored', { detail: { clips: next.video.clips } }))
    layerEvents(prev.layers, next.layers).forEach(tellTour)
    tellTour(clipEvent(next.video.clips))
  }, [updateVideoClips])

  // Bridge for main.ts's C hotkey.
  useEffect(() => {
    window.toggleLiveVideo = toggleLiveVideo
    return () => {
      delete window.toggleLiveVideo
    }
  }, [toggleLiveVideo])

  // Set once a preset load starts, so a shared link never replaces a choice the viewer has made (see the link effect below).
  // Handled already when the visuals booted on the link's preset (main.ts), so it is not loaded a second time.
  const presetLinkHandledRef = useRef(bootPresetId() !== null)
  // The preset a shared link opened that is in no list of the viewer's (another user's), so its cached copy can be checked for age too.
  const linkedPresetRef = useRef<ApiPreset[]>([])
  const presetLinkAskedRef = useRef(false)
  // Each load takes the next token; a load that finds a newer one after an await was overtaken and writes nothing.
  const presetLoadTokenRef = useRef(0)
  // Keeps the people model and the camera ready for the preset being loaded, from before it shows until it does.
  const regionsHoldRef = useRef<RegionsHold | null>(null)
  const releaseRegionsHold = useCallback((): void => {
    regionsHoldRef.current?.release()
    regionsHoldRef.current = null
  }, [])
  const overtakePresetLoad = useCallback((): number => {
    releaseRegionsHold()
    return ++presetLoadTokenRef.current
  }, [releaseRegionsHold])

  /** Loads a preset and shows it, unless a newer load overtakes it (`token`). */
  const loadPreset = useCallback(async (event: PresetRetrieveEvent, token: number): Promise<void> => {
    const name = event.currentTarget?.dataset?.name
    const id = event.currentTarget?.dataset?.id
    if (!name) return
    presetLinkHandledRef.current = true
    const overtaken = (): boolean => token !== presetLoadTokenRef.current
    // A preset decides which Auto areas are on (its `auto` section), so picking one no longer turns Auto off by itself.

    // The default preset is configDefaults: no id, nothing to fetch, nothing to go stale. Every other preset is cached by id with the
    // updatedAt it had when fetched, and a copy the list says has changed is fetched again.
    const listed = id ? [...presetListRef.current, ...linkedPresetRef.current].find(p => p.id === id) : undefined
    const cached = id ? readCachedPresetBody(id) : null
    let cfg: Record<string, unknown> | null = cached && isCurrent(cached, listed?.updatedAt)
      ? cached.config
      : !id && name === 'default' ? toStoredConfig(configDefaults) : null

    if (!cfg) {
      if (!id) {
        console.error(`Preset "${name}" has no id and is not the default`)
        return
      }
      try {
        const result = await axios.get<{ config: Record<string, unknown>; updatedAt?: string | null }>('/api/preset', {
          params: { id },
          timeout: API_REQUEST_TIMEOUT_MS,
        })
        cfg = result.data.config
        writeCachedPresetBody(id, { config: cfg, updatedAt: result.data.updatedAt ?? null })
      } catch (err) {
        // Offline (or the API is down): an out-of-date copy beats none.
        if (!cached) {
          console.error(`Preset "${name}" is not cached and the API is unreachable`, err)
          return
        }
        console.warn(`Using the cached copy of "${name}" (could not check for a newer one)`)
        cfg = cached.config
      }
    }

    if (overtaken()) return

    // A look with a people region or effect is wrong until the model runs or the clip's outlines are in (and the camera, if it shows it), so the one on screen plays on until then.
    const { layers, video, people } = readPreset(cfg).config
    const source = usesPeopleMask(layers, people) ? peopleSourceKind(layers, video.clips) : null
    if (source) {
      const hold = peopleRegions.hold(source, video.clips)
      regionsHoldRef.current = hold
      await hold.ready
      if (overtaken()) return
    }

    const { config: loaded, start } = readPreset(cfg)
    const { config: resolved, active } = resolveUserReferenceIn(loaded, userContextRef.current)
    // A stored focus belongs to the image it was set on, and an `@user` logo is a different image for every viewer.
    const next = active.logo ? await withSuggestedLogoFocus(resolved) : resolved
    if (overtaken()) return
    // Same reasoning as updateParticleSprites: warm the cache before the config write triggers
    // a rebuild, so a preset's not-yet-cached sprites don't race a cold cross-origin load.
    await warmSpriteCache([...next.particle.sprites.value, ...next.logo.sprite.value])
    if (overtaken()) return
    activeUserReferenceRef.current = active
    presetBaselineStore.set(next)
    baselineShapeRef.current = start.shape
    activePresetIdRef.current = id || null
    // The removed layer belonged to the look this one replaces.
    layerUndoStore.clear()
    // Effective clips: a disabled video layer has no plane, same as an empty clip list. Read here, not before the waits above, since a
    // layer switched meanwhile (its hotkey, an Undo) changes what is playing.
    const prevClips = effectiveClips(window.config)
    setConfig(next)
    window.config = next
    countPresetLoad()
    applyPresetStart(start)
    tellVideoLayer(prevClips, effectiveClips(next))
  }, [])

  const retrieveConfigPreset = useCallback(async (event: PresetRetrieveEvent): Promise<void> => {
    const token = overtakePresetLoad()
    try {
      await loadPreset(event, token)
    } finally {
      // It shows by now, and its own regions keep them going, or it failed. A newer load has a hold of its own.
      if (token === presetLoadTokenRef.current) releaseRegionsHold()
    }
  }, [loadPreset, overtakePresetLoad, releaseRegionsHold])

  // A shared link (`?preset=<pack slug>/<preset name>`) loads its preset once, as soon as the lists can resolve it: the cached
  // lists first, then the live ones, or the server for another user's preset, which no list has. Any preset load the viewer starts before then (default included) wins, and the link is dropped.
  useEffect(() => {
    if (presetLinkHandledRef.current) return
    const value = new URLSearchParams(window.location.search).get(PRESET_LINK_PARAM)
    if (!value) {
      presetLinkHandledRef.current = true
      return
    }
    const preset = resolvePresetLink(value, presetList, packList)
    if (preset?.id) {
      presetLinkHandledRef.current = true
      void retrieveConfigPreset({ currentTarget: { dataset: { name: preset.name, id: preset.id } } })
      return
    }
    const link = parsePresetLink(value)
    if (!link || presetLinkAskedRef.current) return
    presetLinkAskedRef.current = true
    // Retried like the lists, so a cold start does not leave the link on the default look. A 404 is final.
    void readWithRetry(
      async attempt => {
        const { data } = await axios.get<unknown>('/api/presetLink', {
          params: { pack: link.packSlug, preset: link.presetSlug },
          timeout: timeoutForAttempt(attempt),
        })
        return isApiPreset(data) ? data : null
      },
      linked => {
        if (!linked) return
        linkedPresetRef.current = [linked]
        void retrieveConfigPreset({ currentTarget: { dataset: { name: linked.name, id: linked.id } } })
      },
      err => console.warn('Could not look up the shared preset', err),
      () => presetLinkHandledRef.current,
    )
  }, [presetList, packList, retrieveConfigPreset])

  const snapshotConfig = useCallback((): ConfigSnapshot => {
    return {
      config: window.config,
      baseline: presetBaselineStore.get(),
      baselineShape: baselineShapeRef.current,
      presetId: activePresetIdRef.current,
      start: currentStart(window.config),
      userReferences: activeUserReferenceRef.current,
    }
  }, [])

  const revertConfig = useCallback(({ config: snapshot, baseline, baselineShape, presetId, start, userReferences }: ConfigSnapshot) => {
    activeUserReferenceRef.current = userReferences
    presetBaselineStore.set(baseline)
    baselineShapeRef.current = baselineShape
    activePresetIdRef.current = presetId
    // A preset still loading must not land on what is put back.
    if (!isKeepingPresetLoad()) overtakePresetLoad()
    layerUndoStore.clear()
    const prevClips = effectiveClips(window.config)
    setConfig(snapshot)
    window.config = snapshot
    tellVideoLayer(prevClips, effectiveClips(snapshot))
    countPresetLoad()
    // The preview moved the camera, both bearings and the fractal's shape, which the config does not hold.
    applyPresetStart(start)
  }, [overtakePresetLoad])

  const resetConfig = useCallback(
    () => retrieveConfigPreset({ currentTarget: { dataset: { name: 'default' } } }),
    [retrieveConfigPreset]
  )

  const resetConfigItem = useCallback((category: ConfigSectionKey, item: string) => {
    const baseItem = Object.entries<ConfigItem>(presetBaselineStore.get()[category]).find(([key]) => key === item)?.[1]
    if (!baseItem || Array.isArray(baseItem.value)) return
    const { value } = baseItem
    tourEvents.mute(() => updateConfigItem(category, item, value))
  }, [updateConfigItem])

  // Bridge for the mobile shell's double-tap reset (input/touchController.ts), which lives outside the React tree.
  useEffect(() => {
    window.resetConfigItem = resetConfigItem
    return () => {
      delete window.resetConfigItem
    }
  }, [resetConfigItem])

  // The layer's opacity, blend mode and region as the active preset had them. Whether it is on is left alone: that is the icon's.
  const restoreLayerLook = useCallback((key: LayerType): void => {
    const { opacity, blendMode, region } = presetBaselineStore.get().layers.meta[key]
    setLayerOpacity(key, opacity.value)
    setLayerBlendMode(key, blendMode)
    setLayerRegion(key, region)
  }, [setLayerOpacity, setLayerBlendMode, setLayerRegion])

  const resetConfigSection = useCallback(async (category: ConfigSectionKey) => {
    const baseline = presetBaselineStore.get()
    // Same reasoning as retrieveConfigPreset: warm the sprites before the write triggers a particle rebuild.
    if (category === 'particle') await warmSpriteCache(baseline.particle.sprites.value)
    // A layer's own section also owns its opacity, blend mode and region, so its reset restores the preset's too. First, since those are
    // committed as values, which would replace a section reset still queued.
    const layer = SECTION_LAYER[category]
    if (layer) restoreLayerLook(layer)
    const withReset = (current: AppConfig): AppConfig => {
      const reset: AppConfig = { ...current, [category]: baseline[category] }
      // Resetting a section puts back the items its Auto area steers, so that area steps back (as changing one of them does).
      return category === 'effects' ? withAutoArea(reset, 'effects', false) : reset
    }
    // At once, so the shape below finds the Type it belongs to. State takes it through an updater, so a change still queued is kept.
    window.config = withReset(window.config)
    setConfig((prev) => {
      const next = withReset(prev)
      window.config = next
      return next
    })
    // The baseline's config does not hold the shape picked on the Shape pad.
    if (category === 'fractal') applyShape(baselineShapeRef.current)
  }, [restoreLayerLook])

  const resetVideoClips = useCallback(() => {
    const baseline = presetBaselineStore.get()
    tourEvents.mute(() => updateVideoClips(baseline.video.clips))
    // Video's second section, the people effects, goes back with its clips. As a value, like the layer's look below, which would replace a
    // change still queued.
    const withPeople: AppConfig = { ...window.config, people: baseline.people }
    window.config = withPeople
    setConfig(withPeople)
    restoreLayerLook('video')
  }, [updateVideoClips, restoreLayerLook])

  // Swaps the active preset's resolved `@user` stand-in back to the sentinel, so a saved preset never stores one user's logo.
  const particleStandIn = userReferenceStandInOf(config, activeUserReferenceRef.current, 'particle')
  const logoStandIn = userReferenceStandInOf(config, activeUserReferenceRef.current, 'logo')
  const userReferenceStandIn = useMemo<Record<UserReferenceSlot, string | null>>(() => ({ particle: particleStandIn, logo: logoStandIn }), [particleStandIn, logoStandIn])

  const withUserReference = useCallback((cfg: AppConfig): AppConfig => {
    const active = activeUserReferenceRef.current
    return USER_REFERENCE_SLOTS.reduce((acc, slot) => {
      const reference = active[slot]
      return reference ? withSlotSprites(acc, slot, restoreUserReference(slotSprites(acc, slot), reference)) : acc
    }, cfg)
  }, [])

  // User data (logo / display name) can land after a preset with `@user` is already active: re-resolve it in place.
  useEffect(() => {
    const active = activeUserReferenceRef.current
    const changed: { slot: UserReferenceSlot; reference: ActiveUserReference; next: string }[] = []
    const updated: ActiveUserReferences = {}
    for (const slot of USER_REFERENCE_SLOTS) {
      const reference = active[slot]
      if (!reference) continue
      const next = resolveUserParticle(userContext, reference.presetFallback)
      if (next === reference.resolved) {
        updated[slot] = reference
        continue
      }
      updated[slot] = { ...reference, ...swapUserReference(slotSprites(presetBaselineStore.get(), slot), reference, next).reference }
      changed.push({ slot, reference, next })
    }
    if (changed.length === 0) return
    const swap = (cfg: AppConfig): AppConfig =>
      changed.reduce(
        (acc, { slot, reference, next }) => withSlotSprites(acc, slot, swapUserReference(slotSprites(acc, slot), reference, next).sprites),
        cfg,
      )
    activeUserReferenceRef.current = updated
    presetBaselineStore.set(swap(presetBaselineStore.get()))
    const logoNext = changed.find(c => c.slot === 'logo')?.next
    void warmSpriteCache(changed.map(c => c.next)).then(async () => {
      // The viewer's logo just landed (or changed): aim the zoom at the point it suggests, as at preset load.
      const focus = logoNext === undefined ? undefined : await loadZoomFocus(getResolvedSpriteUrl(logoNext))
      if (focus) presetBaselineStore.set(withLogoFocus(presetBaselineStore.get(), focus))
      setConfig(prev => {
        const swapped = swap(prev)
        const n = focus ? withLogoFocus(swapped, focus) : swapped
        window.config = n
        return n
      })
    })
  }, [userContext.logoParticle, userContext.displayName])

  /** The live config as a preset stores it, with where the camera, both bearings and a fractal shape picked by hand are. */
  const storeLive = useCallback(
    (keepsUserReference: boolean = true): StoredConfig =>
      toStoredConfig(keepsUserReference ? withUserReference(window.config) : window.config, currentStart(window.config)),
    [withUserReference],
  )

  /** The look alone, to tell whether the visitor has changed it: without where the camera and the bearings have moved to. */
  const readShown = useCallback(
    (): string => JSON.stringify(toStoredConfig(withUserReference(window.config), { shape: currentStart(window.config).shape })),
    [withUserReference],
  )

  const readLook = useCallback((): LiveLook => ({
    // The server takes `@user` from an admin only, so anybody else keeps what it stands for on their screen.
    config: storeLive(isAdmin),
    logo: window.config.logo.sprite.value[0],
    sourcePresetId: activePresetIdRef.current ?? undefined,
    shown: readShown(),
  }), [storeLive, readShown, isAdmin])

  const showTourSave = useCallback(async ({ id, name, updatedAt = null }: SavedAnswer, saved: Record<string, unknown>): Promise<void> => {
    // What was just saved is current, so it loads without a request.
    writeCachedPresetBody(id, { config: saved, updatedAt })
    refreshPresets()
    refreshAccount()
    // A look changed since stays: the preset is in the list.
    if (!lookLoad.allows(readShown())) return
    await retrieveConfigPreset({ currentTarget: { dataset: { name, id } } })
  }, [retrieveConfigPreset, readShown])

  const tourSave = usePendingPreset({ viewerId, isNewAccount: isMadeBySession(user?.createdAt, session?.createdAt), getToken, readLook, onSaved: showTourSave })

  const savePreset = useCallback(async (name: string, pack: string, force?: boolean) => {
    // The live config, read when saving, so this callback does not change (and re-render everything that holds it) with every config change.
    const live = window.config
    // A logo from the tour only has an address on this page, so a preset with it would lose it.
    if (live.logo.sprite.value.some((logo) => tourLogo.getImage(logo) !== null)) {
      throw Object.assign(new Error('The tour logo is not uploaded'), { response: { status: 400, data: { error: 'The logo from the tour is only on this device. Upload it under Logo, or pick another, then save.' } } })
    }
    // All read before the first wait, so a preset loaded meanwhile can't mix into what is saved.
    const storedConfig = storeLive()
    const { shape } = currentStart(live)
    const sourcePresetId = activePresetIdRef.current ?? undefined
    const token = await getToken()
    if (!token) throw Object.assign(new Error('Not authenticated'), { response: { status: 401, data: { error: 'Not authenticated — try signing out and back in' } } })
    const { data } = await axios.post<{ id: string; name: string; updatedAt?: string | null; isOwn?: boolean }>('/api/savePreset', {
      name,
      pack,
      config: storedConfig,
      force: force ?? false,
      sourcePresetId,
    }, {
      headers: { Authorization: `Bearer ${token}` },
    })
    presetBaselineStore.set(live)
    baselineShapeRef.current = shape
    // The live config is now the viewer's own preset.
    activePresetIdRef.current = data.id
    const sprite = live.particle.sprites.value[0] ?? 'fractaleye.png'
    const updatedAt = data.updatedAt ?? null
    // An admin saving into a built-in pack, or over a built-in preset, writes that built-in preset rather than one of their own.
    const savedIsOwn = data.isOwn ?? true
    // What was just saved is current: keep it so opening this preset needs no request.
    writeCachedPresetBody(data.id, { config: storedConfig, updatedAt })
    // Signed out or in as someone else while it saved: the lists, usage and cached list are theirs now, so none of this is added to them.
    if (settingsViewerRef.current !== viewerId) return
    // A global preset can share a name with the viewer's own (the model is unique on name and user), so a name only matches an own entry,
    // and only for an own save: a built-in one is found by its id.
    const matches = (p: PresetMeta): boolean => p.id === data.id || (savedIsOwn && p.isOwn && p.name === data.name)
    const prev = presetListRef.current
    const replaced = prev.find(matches)
    const isNew = replaced === undefined
    // The packs it was already in stay (a save adds the preset to its pack, it never takes it out of the others).
    const packs = [...new Set([...(replaced?.packs ?? []), ...(pack ? [pack] : [])])]
    const newPreset: PresetMeta = {
      id: data.id, name: data.name, label: toLabel(data.name), pack, packs, sprite, isOwn: savedIsOwn, updatedAt, outline: toOutline(storedConfig),
    }
    const next = isNew ? [...prev, newPreset] : prev.map(p => (matches(p) ? newPreset : p))
    setPresetList(next)
    if (isNew && savedIsOwn) setUsage(current => (current ? { ...current, savedPresets: current.savedPresets + 1 } : current))
    // Keep the cached list current, so a reload with the API down still shows what was just saved.
    updatePresetListCache(viewerId, {
      presets: next.flatMap(({ id, name: presetName, pack: presetPack, packs: presetPacks, sprite: presetSprite, isOwn, updatedAt: presetUpdatedAt, outline }) =>
        id ? [{ id, name: presetName, pack: presetPack, packs: presetPacks, sprite: presetSprite, isOwn, updatedAt: presetUpdatedAt ?? null, outline }] : []),
    })
  }, [getToken, storeLive, viewerId])

  const contextValue = useMemo<ConfigContextValue>(() => ({
    updateConfigItem,
    setAllAuto,
    updateVideoClips,
    toggleLiveVideo,
    updateParticleSprites,
    updateLogoSprite,
    applyUserReference,
    releaseUserReference,
    userReferenceStandIn,
    updateColorList,
    addLayer,
    removeLayer,
    undoRemoveLayer,
    setLayerEnabled,
    setLayerOpacity,
    setLayerBlendMode,
    setLayerRegion,
    moveLayer,
    retrieveConfigPreset,
    snapshotConfig,
    revertConfig,
    resetConfig,
    resetConfigItem,
    resetConfigSection,
    resetVideoClips,
    savePreset,
    tourSave,
    isSignedIn: isSignedIn ?? false,
    isMaybeSignedIn: isLoaded ? isSignedIn === true : isSignedInCookie(document.cookie),
    currentUserId: user?.id ?? null,
    getToken,
    presets: presetList,
    packs: packList,
    userSettings,
    isAdmin: isSignedIn === true && isAdmin,
    entitlements,
    usage,
    refreshAccount,
    userSprite,
    userName: displayName,
    updateUserSettings,
  }), [
    updateConfigItem, setAllAuto, updateVideoClips, toggleLiveVideo, updateParticleSprites, updateLogoSprite, applyUserReference, releaseUserReference, userReferenceStandIn,
    updateColorList, addLayer, removeLayer, undoRemoveLayer, setLayerEnabled, setLayerOpacity, setLayerBlendMode, setLayerRegion, moveLayer, retrieveConfigPreset, snapshotConfig, revertConfig, resetConfig, resetConfigItem,
    resetConfigSection, resetVideoClips, savePreset, tourSave, isLoaded, isSignedIn, user?.id, getToken, presetList, packList, userSettings, isAdmin, userSprite,
    displayName, updateUserSettings, entitlements, usage,
  ])

  return (
    <ConfigContext.Provider value={contextValue}>
      {children}
    </ConfigContext.Provider>
  )
}
