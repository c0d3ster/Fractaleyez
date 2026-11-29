import React, { useState, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react'
import { perfProbe } from '../../../visualization/perf'
import { autoAreaOf, autoAreaValues, autoMode, withAllAutoAreas, withAutoArea } from '../../../automode'
import { configStore } from './useConfigSelector'
import axios from 'axios'
import { useAuth, useUser } from '@clerk/clerk-react'

import { cameraStart, keepDisabledLayerSections, toStoredConfig } from '../../../config/storedConfig'
import { bootConfig } from '../../../config/bootConfig'
import { AppConfig, BlendMode, ConfigItem, LayerKey, ParticleConfigSection, configDefaults } from '../../../config/configDefaults'
import { LAYER_CAP } from '../../../config/layers'
import { mergeLayers, presentLayers } from '../../../config/mergeLayers'
import { particleConfig } from '../../../config/particle.config'
import { isLiveClip, LIVE_CLIP, normalizeClips } from '../../../config/video.config'
import { getResolvedSpriteUrl, warmSpriteCache } from '../../../utils/spriteCache'
import { ApiPack, ApiPreset, readPresetListCache, updatePresetListCache } from '../../../utils/presetListCache'
import { isCurrent, readCachedPresetBody, writeCachedPresetBody } from '../../../utils/presetBodyCache'
import { PRESET_LINK_PARAM, resolvePresetLink } from '../../../utils/presetLink'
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
import { UserSettings, USER_SETTINGS_SAVE_DEBOUNCE_MS } from '../../../config/userSettings.config'
import { isValidBandSelection } from 'beatsense'
import { QUALITY_SETTING_DEFAULT } from '../../../config/quality.config'
import { CONTROLS_MODE_DEFAULT } from '../../../config/mobileControls.config'
import { getControlsMode, setControlsMode } from '../../mobile/controlsMode'
import { Entitlements, Usage } from '../../../config/plans.config'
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
  updatedAt?: string | null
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

/** Human-readable label: camelCase → words; does not add spaces before capitals that already follow a space. */
const toLabel = (name: string): string => {
  const collapsed = name.trim().replace(/\s+/g, ' ')
  if (!collapsed) return collapsed
  const spaced = collapsed.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim()
  return spaced.replace(/^./, c => c.toUpperCase())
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

export type ConfigSectionKey = 'user' | 'fractal' | 'audio' | 'effects' | 'color' | 'particle' | 'orbit' | 'logo'

/** The sections that are a layer's own (video is not a plain section and resets through resetVideoClips). */
const SECTION_LAYER: Partial<Record<ConfigSectionKey, LayerKey>> = { fractal: 'fractal', orbit: 'orbit', logo: 'logo' }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string')

/** A preset item is stored as a bare value; older presets stored the whole item object, so unwrap its `value`. */
const unwrapStoredValue = (stored: unknown): unknown => (isRecord(stored) && 'value' in stored ? stored.value : stored)

/** Applies a stored value onto a default item, or returns null when the value is the wrong type for that item. */
const withStoredValue = (item: ConfigItem, stored: unknown): ConfigItem | null => {
  const value = unwrapStoredValue(stored)
  switch (item.type) {
  case 'slider':
    return typeof value === 'number' && Number.isFinite(value) ? { ...item, value } : null
  case 'checkbox':
    return typeof value === 'boolean' ? { ...item, value } : null
  case 'multiselect':
    return isStringArray(value) ? { ...item, value } : null
  }
}

// Out-of-range slider values are kept on purpose: a preset may go beyond min/max, which only bound the UI.
const mergeConfigSection = <C extends ConfigSectionKey | 'auto'>(category: C, loaded: Record<string, unknown> | undefined | null): AppConfig[C] => {
  const def = configDefaults[category] as Record<string, ConfigItem>
  if (!loaded || typeof loaded !== 'object') {
    return configDefaults[category]
  }
  const out = { ...def } as Record<string, ConfigItem>
  for (const [key, defaultItem] of Object.entries(def)) {
    const merged = withStoredValue(defaultItem, loaded[key])
    if (merged) out[key] = merged
  }
  return out as AppConfig[C]
}

const normalizeParticleSpritesValue = (sprites: unknown): string[] => {
  const raw = Array.isArray(sprites) ? sprites.filter((s): s is string => typeof s === 'string') : []
  const { sprites_MIN: spritesMin, sprites_MAX: spritesMax } = particleConfig
  const deduped = [...new Set(raw)].slice(0, spritesMax)
  let next = deduped
  if (next.length < spritesMin) {
    const pad = configDefaults.particle.sprites.value[0] ?? 'fractaleye.png'
    next = [...next, ...Array(spritesMin - next.length).fill(pad)].slice(0, spritesMax)
  }
  return next
}

const mergeVideo = (loaded: unknown): AppConfig['video'] => {
  const catalog = [...configDefaults.video.allClips]
  if (!loaded || typeof loaded !== 'object') {
    return { clips: [], allClips: catalog, index: 0 }
  }
  const l = loaded as Record<string, unknown>
  const clips = Array.isArray(l.clips) ? normalizeClips(l.clips as string[]) : []
  const allClips = [...new Set([...catalog, ...clips])]
  const indexRaw = typeof l.index === 'number' && Number.isFinite(l.index) ? Math.floor(l.index) : 0
  const index = clips.length === 0 ? 0 : Math.min(Math.max(0, indexRaw), clips.length - 1)
  return { clips, allClips, index }
}

/** Saturation used to live in the particle section; older presets (bundled, cached or stored) still carry it there. */
const colorSectionFrom = (cfg: Record<string, unknown>): Record<string, unknown> | undefined => {
  const legacySaturation = isRecord(cfg.particle) ? cfg.particle.saturation : undefined
  const color = isRecord(cfg.color) ? cfg.color : undefined
  if (legacySaturation === undefined) return color
  return { saturation: legacySaturation, ...color }
}

/** Presets from disk/API may omit multiselect metadata or use older shapes — merge with defaults so UI + viz stay valid. */
const normalizeLoadedPreset = (cfg: Record<string, unknown>): AppConfig => {
  const particle = mergeConfigSection('particle', cfg.particle as Record<string, unknown> | undefined) as ParticleConfigSection
  const video = mergeVideo(cfg.video)
  return {
    user: mergeConfigSection('user', cfg.user as Record<string, unknown> | undefined),
    fractal: mergeConfigSection('fractal', cfg.fractal as Record<string, unknown> | undefined),
    audio: mergeConfigSection('audio', cfg.audio as Record<string, unknown> | undefined),
    effects: mergeConfigSection('effects', cfg.effects as Record<string, unknown> | undefined),
    color: mergeConfigSection('color', colorSectionFrom(cfg)),
    particle: {
      ...particle,
      sprites: {
        ...particle.sprites,
        value: normalizeParticleSpritesValue(particle.sprites.value),
      },
    },
    orbit: mergeConfigSection('orbit', cfg.orbit as Record<string, unknown> | undefined),
    video,
    layers: mergeLayers(cfg.layers, presentLayers(cfg, video.clips.length)),
    logo: mergeConfigSection('logo', cfg.logo as Record<string, unknown> | undefined),
    // A preset that stores no `auto` (every one saved before it existed) gets every area on.
    auto: mergeConfigSection('auto', cfg.auto as Record<string, unknown> | undefined),
  }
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
  setLayerEnabled: (key: LayerKey, enabled: boolean) => boolean
  setLayerOpacity: (key: LayerKey, opacity: number) => void
  setLayerBlendMode: (key: LayerKey, blendMode: BlendMode) => void
  moveLayer: (key: LayerKey, toIndex: number) => void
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
  isSignedIn: boolean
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
export type ConfigSnapshot = { config: AppConfig; baseline: AppConfig; presetId: string | null }

export const connectConfigActions = <P extends Partial<ConfigContextValue>>(WrappedComponent: React.ComponentType<P>) =>
  (props: Omit<P, keyof ConfigContextValue>): React.ReactElement => {
    const context = useContext(ConfigContext)
    return <WrappedComponent {...({ ...props, ...context } as unknown as P)} />
  }

export const ConfigProvider = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const { getToken } = useAuth()
  const { isSignedIn, isLoaded, user } = useUser()
  // Who the preset and pack lists belong to; null is signed out. Only meaningful once Clerk has loaded.
  const viewerId = isSignedIn ? (user?.id ?? null) : null

  // configDefaults is the default look (every layer on), so the first frame needs nothing from the API.
  const [config, setConfig] = useState<AppConfig>(() => {
    // The same object the visuals started on (main.ts runs before the UI mounts).
    const initial = bootConfig()
    window.config = initial
    configStore.set(initial)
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

  // Values the active preset had when it loaded (or was last saved); the target of per-item and per-section reset.
  const baselineRef = useRef<AppConfig>(config)
  // The preset the live config was loaded from (null for the default look). Sent with a save so the server can refuse one from a premium preview.
  const activePresetIdRef = useRef<string | null>(null)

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
  const settingsSaveTimerRef = useRef<number | null>(null)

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
    const load = async (): Promise<void> => {
      try {
        const token = await getToken()
        const { data } = await axios.get<ApiPreset[]>('/api/presets', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        })
        if (cancelled) return
        startupTimeline.mark('presets')
        setPresetList(data.map(toPresetMeta))
        updatePresetListCache(viewerId, { presets: data })
      } catch (err) {
        console.error('Failed to load presets from API, keeping the cached list', err)
        if (cancelled) return
        setPresetList(prev => (prev.length > 0 ? prev : [DEFAULT_PRESET_META]))
      }
    }
    void load()
    return () => { cancelled = true }
  }, [getToken, isLoaded, viewerId])

  useEffect(() => {
    if (!isLoaded) return undefined
    let cancelled = false
    const load = async (): Promise<void> => {
      try {
        const token = await getToken()
        const { data } = await axios.get<ApiPack[]>('/api/packs', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        })
        if (cancelled) return
        setPackList(data)
        updatePresetListCache(viewerId, { packs: data })
      } catch (err) {
        console.error('Failed to load packs, keeping the cached list', err)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [getToken, isLoaded, viewerId, accountVersion])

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

  // Lazy-creates/fetches the app-data user doc. Independent of the preset/pack loads above:
  // a timeout or 5xx here must never block preset/pack data or the bundled-preset fallback.
  useEffect(() => {
    if (!isSignedIn) return
    let cancelled = false
    const load = async (): Promise<void> => {
      try {
        const token = await getToken()
        if (!token) return
        const { data } = await axios.get<ApiMeResponse>('/api/me', { headers: { Authorization: `Bearer ${token}` } })
        if (cancelled) return
        setUserSettings(data.settings)
        setDisplayName(data.displayName || null)
        setIsAdmin(data.isAdmin === true)
        setEntitlements(data.entitlements ?? null)
        setUsage(data.usage ?? null)
        // A full load without a saved quality is Auto (and without a saved controls mode, Full), so a new account does not inherit
        // what the last one set.
        applyUserSettingsSideEffects({
          ...data.settings,
          quality: data.settings.quality ?? QUALITY_SETTING_DEFAULT,
          onScreenControls: data.settings.onScreenControls ?? CONTROLS_MODE_DEFAULT,
        })

        // Only when no logo is set yet: persist a sprite-processed copy of the Clerk social photo as the
        // user's logoParticle, so the `@user` resolver's per-user-settings rung already covers it.
        if (data.settings.logoParticle || clerkPhotoAttemptedForRef.current === user?.id || !user?.hasImage) return
        clerkPhotoAttemptedForRef.current = user.id
        const url = await persistClerkPhotoAsLogo(user.imageUrl, token)
        if (cancelled || !url || userContextRef.current.logoParticle) return
        updateUserSettings({ logoParticle: url })
      } catch (err) {
        console.error('Failed to load /api/me', err)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [isSignedIn, getToken, user?.id])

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
    const load = async (): Promise<void> => {
      try {
        const token = await getToken()
        if (!token) return
        const { data } = await axios.get<ApiMeResponse>('/api/me', { headers: { Authorization: `Bearer ${token}` } })
        if (cancelled) return
        setIsAdmin(data.isAdmin === true)
        setEntitlements(data.entitlements ?? null)
        setUsage(data.usage ?? null)
      } catch (err) {
        console.error('Failed to refresh /api/me', err)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [isSignedIn, getToken, accountVersion])

  // Back from Stripe Checkout: the webhook may not have landed yet, so ask the billing endpoint, which reconciles with Stripe,
  // then re-read the plan and the packs it unlocks. The success redirect itself grants nothing.
  useEffect(() => {
    if (!isSignedIn) return
    const url = new URL(window.location.href)
    if (!url.searchParams.has(BILLING_RETURN_PARAM)) return
    url.searchParams.delete(BILLING_RETURN_PARAM)
    window.history.replaceState(window.history.state, '', url.toString())
    const reconcile = async (): Promise<void> => {
      try {
        const token = await getToken()
        if (token) await axios.get('/api/billing', { headers: { Authorization: `Bearer ${token}` } })
      } catch (err) {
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
    setUserSettings(prev => ({
      ...prev,
      ...patch,
      hud: patch.hud ? { ...prev?.hud, ...patch.hud } : prev?.hud,
    }))
    applyUserSettingsSideEffects(patch)

    // Signed out there is no account to save to; the quality setting is remembered in this browser instead (the controls mode
    // always is, by applyUserSettingsSideEffects).
    if (!isSignedIn) {
      if (patch.quality) writeGuestQuality(patch.quality)
      return
    }

    pendingSettingsPatchRef.current = {
      ...pendingSettingsPatchRef.current,
      ...patch,
      hud: patch.hud ? { ...pendingSettingsPatchRef.current.hud, ...patch.hud } : pendingSettingsPatchRef.current.hud,
    }

    if (settingsSaveTimerRef.current) window.clearTimeout(settingsSaveTimerRef.current)
    settingsSaveTimerRef.current = window.setTimeout(() => {
      settingsSaveTimerRef.current = null
      const toSave = pendingSettingsPatchRef.current
      pendingSettingsPatchRef.current = {}
      void (async () => {
        try {
          const token = await getToken()
          if (!token) return
          await axios.patch('/api/me', toSave, { headers: { Authorization: `Bearer ${token}` } })
        } catch (err) {
          console.error('Failed to save user settings', err)
        }
      })()
    }, USER_SETTINGS_SAVE_DEBOUNCE_MS)
  }, [isSignedIn, getToken])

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

  // Reads window.config (kept in sync with state) so the cap result can be returned synchronously.
  const setLayerEnabled = useCallback((key: LayerKey, enabled: boolean): boolean => {
    const prev = window.config
    const current = prev.layers.meta[key].enabled.value
    if (current === enabled) return true
    const enabledCount = Object.values(prev.layers.meta).filter(m => m.enabled.value).length
    if (enabled && enabledCount >= LAYER_CAP) return false
    const next: AppConfig = {
      ...prev,
      layers: {
        ...prev.layers,
        meta: {
          ...prev.layers.meta,
          [key]: { ...prev.layers.meta[key], enabled: { ...prev.layers.meta[key].enabled, value: enabled } },
        },
      },
    }
    window.config = next
    setConfig(next)
    if (key === 'video') {
      window.dispatchEvent(new CustomEvent('videoClipsRestored', { detail: { clips: enabled ? next.video.clips : [] } }))
    }
    return true
  }, [])

  // Bridge for main.ts's hotkeys (layer toggles, the shockwave switch), which live outside the React tree.
  useEffect(() => {
    window.setLayerEnabled = setLayerEnabled
    window.updateConfigItem = updateConfigItem
    return () => {
      delete window.setLayerEnabled
      delete window.updateConfigItem
    }
  }, [setLayerEnabled, updateConfigItem])

  const setLayerOpacity = useCallback((key: LayerKey, opacity: number) => {
    setConfig((prev) => {
      const { min, max } = prev.layers.meta[key].opacity
      const value = Math.min(Math.max(opacity, min), max)
      const n: AppConfig = {
        ...prev,
        layers: {
          ...prev.layers,
          meta: {
            ...prev.layers.meta,
            [key]: { ...prev.layers.meta[key], opacity: { ...prev.layers.meta[key].opacity, value } },
          },
        },
      }
      window.config = n
      return n
    })
  }, [])

  const setLayerBlendMode = useCallback((key: LayerKey, blendMode: BlendMode) => {
    setConfig((prev) => {
      if (prev.layers.meta[key].blendMode === blendMode) return prev
      const n: AppConfig = {
        ...prev,
        layers: { ...prev.layers, meta: { ...prev.layers.meta, [key]: { ...prev.layers.meta[key], blendMode } } },
      }
      window.config = n
      return n
    })
  }, [])

  const moveLayer = useCallback((key: LayerKey, toIndex: number) => {
    setConfig((prev) => {
      const from = prev.layers.order.indexOf(key)
      if (from === -1) return prev
      const order = prev.layers.order.filter(k => k !== key)
      order.splice(Math.min(Math.max(toIndex, 0), order.length), 0, key)
      const n: AppConfig = { ...prev, layers: { ...prev.layers, order } }
      window.config = n
      return n
    })
  }, [])

  const updateVideoClips = useCallback((clips: string[]) => {
    setConfig((prev) => {
      const hadClips = prev.video.clips.length > 0
      const hasClips = clips.length > 0
      let video = { ...prev.video, clips }
      if (!hasClips) {
        video = { ...video, index: 0 }
      } else if (video.index >= clips.length) {
        video = { ...video, index: clips.length - 1 }
      }
      const next = { ...prev, video } as AppConfig
      window.config = next
      // Only (re)create or tear down the video element when clips go on/off, and only while the video layer is
      // enabled (a disabled layer has no element). Dispatching on every checkbox change would restart playback.
      if (!prev.layers.meta.video.enabled.value) return next
      if (!hadClips && hasClips) {
        window.dispatchEvent(new CustomEvent('videoClipsRestored', { detail: { clips } }))
      } else if (hadClips && !hasClips) {
        window.dispatchEvent(new CustomEvent('videoClipsRestored', { detail: { clips: [] } }))
      } else if (hadClips && hasClips) {
        // The list changed while playing: let the layer fade away from a clip that was just unselected.
        window.dispatchEvent(new CustomEvent('videoClipsChanged', { detail: { clips } }))
      }
      return next
    })
  }, [])

  // The clips that were on before the camera took over, so switching back brings them back (the preset's default clips when the camera came with a preset).
  const clipsBeforeLiveRef = useRef<string[]>([])

  const toggleLiveVideo = useCallback((): void => {
    const prev = window.config
    if (prev.video.clips.some(isLiveClip)) {
      const restored = clipsBeforeLiveRef.current.length ? clipsBeforeLiveRef.current : configDefaults.video.clips
      updateVideoClips([...restored])
      return
    }
    clipsBeforeLiveRef.current = prev.video.clips
    const layerOn = prev.layers.meta.video.enabled.value
    const enabledCount = Object.values(prev.layers.meta).filter((layer) => layer.enabled.value).length
    if (layerOn || enabledCount >= LAYER_CAP) {
      updateVideoClips([LIVE_CLIP])
      return
    }
    // Asking for the camera with the video layer off turns the layer on too, in one change so the clips and the switch agree.
    const meta = prev.layers.meta.video
    const next: AppConfig = {
      ...prev,
      video: { ...prev.video, clips: [LIVE_CLIP], index: 0 },
      layers: { ...prev.layers, meta: { ...prev.layers.meta, video: { ...meta, enabled: { ...meta.enabled, value: true } } } },
    }
    window.config = next
    setConfig(next)
    window.dispatchEvent(new CustomEvent('videoClipsRestored', { detail: { clips: next.video.clips } }))
  }, [updateVideoClips])

  // Bridge for main.ts's C hotkey.
  useEffect(() => {
    window.toggleLiveVideo = toggleLiveVideo
    return () => {
      delete window.toggleLiveVideo
    }
  }, [toggleLiveVideo])

  // Set once a preset load starts, so a shared link never replaces a choice the viewer has made (see the link effect below).
  const presetLinkHandledRef = useRef(false)
  // Each load takes the next token; a load that finds a newer one after an await was overtaken and writes nothing.
  const presetLoadTokenRef = useRef(0)

  const retrieveConfigPreset = useCallback(async (event: PresetRetrieveEvent) => {
    const name = event.currentTarget?.dataset?.name
    const id = event.currentTarget?.dataset?.id
    if (!name) return
    presetLinkHandledRef.current = true
    const token = ++presetLoadTokenRef.current
    const overtaken = (): boolean => token !== presetLoadTokenRef.current
    // A preset decides which Auto areas are on (its `auto` section), so picking one no longer turns Auto off by itself.

    // The default preset is configDefaults: no id, nothing to fetch, nothing to go stale. Every other preset is cached by id with the
    // updatedAt it had when fetched, and a copy the list says has changed is fetched again.
    const listed = id ? presetListRef.current.find(p => p.id === id) : undefined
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
        const result = await axios.get<{ config: Record<string, unknown>; updatedAt?: string }>('/api/preset', { params: { id } })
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

    // Effective clips: a disabled video layer has no plane, same as an empty clip list.
    const prevClips = window.config.layers.meta.video.enabled.value ? window.config.video.clips : []
    const loaded = keepDisabledLayerSections(normalizeLoadedPreset(cfg), cfg, window.config)
    const { config: resolved, active } = resolveUserReferenceIn(loaded, userContextRef.current)
    // A stored focus belongs to the image it was set on, and an `@user` logo is a different image for every viewer.
    const next = active.logo ? await withSuggestedLogoFocus(resolved) : resolved
    if (overtaken()) return
    // Same reasoning as updateParticleSprites: warm the cache before the config write triggers
    // a rebuild, so a preset's not-yet-cached sprites don't race a cold cross-origin load.
    await warmSpriteCache([...next.particle.sprites.value, ...next.logo.sprite.value])
    if (overtaken()) return
    activeUserReferenceRef.current = active
    baselineRef.current = next
    activePresetIdRef.current = id || null
    setConfig(next)
    window.config = next
    // A shape picked on the Shape pad is not part of a preset, so loading one hands the shape back to its tour.
    window.clearJuliaShape?.()
    // A preset only stores a camera when it starts off center, so one without it puts the camera back in the middle.
    const camera = cameraStart(cfg.user, next.user.sway.value)
    window.setVirtualCameraPosition?.(camera.x, camera.y)
    const nextClips = next.layers.meta.video.enabled.value ? next.video.clips : []
    const sameClips =
      prevClips.length === nextClips.length &&
      prevClips.every((c, i) => c === nextClips[i])
    if (!sameClips) {
      window.dispatchEvent(new CustomEvent('videoClipsRestored', { detail: { clips: nextClips } }))
    }
  }, [])

  // A shared link (`?preset=<pack slug>/<preset name>`) loads its preset once, as soon as the lists can resolve it: the cached
  // lists first, then the live ones. Any preset load the viewer starts before then (default included) wins, and the link is dropped.
  useEffect(() => {
    if (presetLinkHandledRef.current) return
    const value = new URLSearchParams(window.location.search).get(PRESET_LINK_PARAM)
    if (!value) {
      presetLinkHandledRef.current = true
      return
    }
    const preset = resolvePresetLink(value, presetList, packList)
    if (!preset?.id) return
    presetLinkHandledRef.current = true
    void retrieveConfigPreset({ currentTarget: { dataset: { name: preset.name, id: preset.id } } })
  }, [presetList, packList, retrieveConfigPreset])

  const snapshotConfig = useCallback((): ConfigSnapshot => ({
    config: window.config,
    baseline: baselineRef.current,
    presetId: activePresetIdRef.current,
  }), [])

  const revertConfig = useCallback(({ config: snapshot, baseline, presetId }: ConfigSnapshot) => {
    baselineRef.current = baseline
    activePresetIdRef.current = presetId
    setConfig(snapshot)
    window.config = snapshot
  }, [])

  const resetConfig = useCallback(
    () => retrieveConfigPreset({ currentTarget: { dataset: { name: 'default' } } }),
    [retrieveConfigPreset]
  )

  const resetConfigItem = useCallback((category: ConfigSectionKey, item: string) => {
    const baseItem = Object.entries<ConfigItem>(baselineRef.current[category]).find(([key]) => key === item)?.[1]
    if (!baseItem || Array.isArray(baseItem.value)) return
    updateConfigItem(category, item, baseItem.value)
  }, [updateConfigItem])

  // Bridge for the mobile shell's double-tap reset (input/touchController.ts), which lives outside the React tree.
  useEffect(() => {
    window.resetConfigItem = resetConfigItem
    return () => {
      delete window.resetConfigItem
    }
  }, [resetConfigItem])

  // The layer's opacity and blend mode as the active preset had them. Whether it is on is left alone: that is the power button's.
  const restoreLayerLook = useCallback((key: LayerKey): void => {
    const { opacity, blendMode } = baselineRef.current.layers.meta[key]
    setLayerOpacity(key, opacity.value)
    setLayerBlendMode(key, blendMode)
  }, [setLayerOpacity, setLayerBlendMode])

  const resetConfigSection = useCallback(async (category: ConfigSectionKey) => {
    const baseline = baselineRef.current
    // Same reasoning as retrieveConfigPreset: warm the sprites before the write triggers a particle rebuild.
    if (category === 'particle') await warmSpriteCache(baseline.particle.sprites.value)
    setConfig((prev) => {
      const reset: AppConfig = { ...prev, [category]: baseline[category] }
      // Resetting a section puts back the items its Auto area steers, so that area steps back (as changing one of them does).
      const next = category === 'effects' ? withAutoArea(reset, 'effects', false) : reset
      window.config = next
      return next
    })
    // A layer's own section also owns its opacity and blend mode, so its reset restores the preset's too.
    const layer = SECTION_LAYER[category]
    if (layer) restoreLayerLook(layer)
    // A shape picked on the Shape pad is not config: it lasts until the Tour value changes, which a reset to the same value does not do.
    if (category === 'fractal') window.clearJuliaShape?.()
  }, [restoreLayerLook])

  const resetVideoClips = useCallback(() => {
    updateVideoClips(baselineRef.current.video.clips)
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
      updated[slot] = { ...reference, ...swapUserReference(slotSprites(baselineRef.current, slot), reference, next).reference }
      changed.push({ slot, reference, next })
    }
    if (changed.length === 0) return
    const swap = (cfg: AppConfig): AppConfig =>
      changed.reduce(
        (acc, { slot, reference, next }) => withSlotSprites(acc, slot, swapUserReference(slotSprites(acc, slot), reference, next).sprites),
        cfg,
      )
    activeUserReferenceRef.current = updated
    baselineRef.current = swap(baselineRef.current)
    const logoNext = changed.find(c => c.slot === 'logo')?.next
    void warmSpriteCache(changed.map(c => c.next)).then(async () => {
      // The viewer's logo just landed (or changed): aim the zoom at the point it suggests, as at preset load.
      const focus = logoNext === undefined ? undefined : await loadZoomFocus(getResolvedSpriteUrl(logoNext))
      if (focus) baselineRef.current = withLogoFocus(baselineRef.current, focus)
      setConfig(prev => {
        const swapped = swap(prev)
        const n = focus ? withLogoFocus(swapped, focus) : swapped
        window.config = n
        return n
      })
    })
  }, [userContext.logoParticle, userContext.displayName])

  const savePreset = useCallback(async (name: string, pack: string, force?: boolean) => {
    // The live config, read when saving, so this callback does not change (and re-render everything that holds it) with every config change.
    const live = window.config
    const token = await getToken()
    if (!token) throw Object.assign(new Error('Not authenticated'), { response: { status: 401, data: { error: 'Not authenticated — try signing out and back in' } } })
    const storedConfig = toStoredConfig(withUserReference(live), window.getVirtualCameraPosition?.())
    const { data } = await axios.post<{ id: string; name: string; updatedAt?: string | null; isOwn?: boolean }>('/api/savePreset', {
      name,
      pack,
      config: storedConfig,
      force: force ?? false,
      sourcePresetId: activePresetIdRef.current ?? undefined,
    }, {
      headers: { Authorization: `Bearer ${token}` },
    })
    baselineRef.current = live
    // The live config is now the viewer's own preset.
    activePresetIdRef.current = data.id
    const sprite = live.particle.sprites.value[0] ?? 'fractaleye.png'
    const updatedAt = data.updatedAt ?? null
    // An admin saving into a built-in pack, or over a built-in preset, writes that built-in preset rather than one of their own.
    const savedIsOwn = data.isOwn ?? true
    const newPreset: PresetMeta = { id: data.id, name: data.name, label: toLabel(data.name), pack, sprite, isOwn: savedIsOwn, updatedAt }
    // What was just saved is current: keep it so opening this preset needs no request.
    writeCachedPresetBody(data.id, { config: storedConfig, updatedAt })
    // A global preset can share a name with the viewer's own (the model is unique on name and user), so a name only matches an own entry,
    // and only for an own save: a built-in one is found by its id.
    const matches = (p: PresetMeta): boolean => p.id === data.id || (savedIsOwn && p.isOwn && p.name === data.name)
    const prev = presetListRef.current
    const isNew = !prev.some(matches)
    const next = isNew ? [...prev, newPreset] : prev.map(p => (matches(p) ? newPreset : p))
    setPresetList(next)
    if (isNew && savedIsOwn) setUsage(current => (current ? { ...current, savedPresets: current.savedPresets + 1 } : current))
    // Keep the cached list current, so a reload with the API down still shows what was just saved.
    updatePresetListCache(viewerId, {
      presets: next.flatMap(({ id, name: presetName, pack: presetPack, packs: presetPacks, sprite: presetSprite, isOwn, updatedAt: presetUpdatedAt }) =>
        id ? [{ id, name: presetName, pack: presetPack, packs: presetPacks, sprite: presetSprite, isOwn, updatedAt: presetUpdatedAt ?? null }] : []),
    })
  }, [getToken, withUserReference, viewerId])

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
    setLayerEnabled,
    setLayerOpacity,
    setLayerBlendMode,
    moveLayer,
    retrieveConfigPreset,
    snapshotConfig,
    revertConfig,
    resetConfig,
    resetConfigItem,
    resetConfigSection,
    resetVideoClips,
    savePreset,
    isSignedIn: isSignedIn ?? false,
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
    updateColorList, setLayerEnabled, setLayerOpacity, setLayerBlendMode, moveLayer, retrieveConfigPreset, snapshotConfig, revertConfig, resetConfig, resetConfigItem,
    resetConfigSection, resetVideoClips, savePreset, isSignedIn, user?.id, getToken, presetList, packList, userSettings, isAdmin, userSprite,
    displayName, updateUserSettings, entitlements, usage,
  ])

  return (
    <ConfigContext.Provider value={contextValue}>
      {children}
    </ConfigContext.Provider>
  )
}
