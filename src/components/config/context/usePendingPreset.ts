import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'

import type { StoredConfig } from '../../../config/storedConfig'
import type { Entitlements, Usage } from '../../../config/plans.config'
import { trackEvent } from '../../../tour/analytics'
import { tour, tourLogo } from '../../../tour/tour'
import { isSigningUp, type PendingPreset, pendingPreset } from '../../../utils/pendingPreset'
import { tourLogoStore } from '../../../utils/tourLogoStore'
import { uploadLibrary } from '../../sprites/uploadLibrary'
import { type FlushResult, flushPendingPreset, type SavedAnswer } from './flushPendingPreset'
import { lookLoad } from './lookLoad'
import { singleFlight } from './singleFlight'

const LOCK_NAME = 'fractaleyez-pending-preset'
/** Long enough for a cold start and an upload. A request that hangs would keep the other tabs waiting. */
const TIMEOUT_MS = 30_000

/** Another tab waits for its turn. Without the API (an address that isn't https) the server still takes only one tour save. */
const withLock = async <T,>(run: () => Promise<T>): Promise<T> => {
  if (!navigator.locks) return run()
  return navigator.locks.request(LOCK_NAME, run)
}

/** The look to keep: the live config as presets store it, read before anything is waited for. */
export type LiveLook = {
  config: StoredConfig
  logo: string | undefined
  sourcePresetId: string | undefined
  /** The look alone, without the camera's place, to tell whether the visitor has changed it. */
  shown: string
}

export type TourSave = {
  isSaving: boolean
  /** How the last try ended, until the next one. */
  result: FlushResult | null
  /** Turned down for now by somebody signed in: it stays kept, and is offered again on the next page load or sign-in. */
  isPutOff: boolean
  /** Keeps the live look in this browser. With `isSigningUp` the sign-in that follows saves it. */
  keep: (name: string, options?: { isSigningUp?: boolean; wantsPlans?: boolean }) => Promise<void>
  /** Saves the kept one to the account, optionally under another name. */
  save: (name?: string) => Promise<void>
  putOff: () => void
  discard: () => void
}

type PendingPresetInput = {
  /** Who is signed in, or null. */
  viewerId: string | null
  /** Whether that account was made by the sign-in that is on now. */
  isNewAccount: boolean
  getToken: () => Promise<string | null>
  readLook: () => LiveLook
  /** It is in the account now: re-reads the lists and the usage, and loads it. */
  onSaved: (saved: SavedAnswer, config: Record<string, unknown>) => Promise<void>
}

/** The look from the tour on its way to an account (utils/pendingPreset.ts). A sign-in that ends the sign-up it waits for saves it, also after a redirect. */
export const usePendingPreset = ({ viewerId, isNewAccount, getToken, readLook, onSaved }: PendingPresetInput): TourSave => {
  const [isSaving, setIsSaving] = useState(false)
  const [result, setResult] = useState<FlushResult | null>(null)
  const [isPutOff, setIsPutOff] = useState(false)
  // A save outlasts renders, so it reads the latest.
  const latest = useRef({ viewerId, isNewAccount, getToken, readLook, onSaved })
  useLayoutEffect(() => {
    latest.current = { viewerId, isNewAccount, getToken, readLook, onSaved }
  })
  // The image as well as in IndexedDB, which the browser may block.
  const keptLogo = useRef<{ keptAt: number; image: Blob } | null>(null)
  // Where an image from this page went, so keeping the look again under another name uploads nothing.
  const uploaded = useRef(new WeakMap<Blob, string>())
  const [flight] = useState(singleFlight)
  /** The one this page went to sign up for. */
  const awaitedHere = useRef<number | null>(null)

  const keep = useCallback<TourSave['keep']>(async (name, { isSigningUp: isLeaving = false, wantsPlans = false } = {}) => {
    const { config, logo, sourcePresetId, shown } = latest.current.readLook()
    lookLoad.mark(shown)
    const image = config.logo ? tourLogo.getImage(logo) : null
    const address = image ? uploaded.current.get(image) : undefined
    const hasLogo = image !== null && address === undefined
    const now = Date.now()
    const pending: PendingPreset = {
      keptAt: now,
      name,
      config: image ? { ...config, logo: { ...config.logo, sprite: address === undefined ? [] : [address] } } : config,
      tourSave: true,
      hasLogo,
      ...(sourcePresetId !== undefined && { sourcePresetId }),
      ...(isLeaving && { signUpAt: now, bowsOut: true }),
      ...(wantsPlans && { wantsPlans }),
    }
    keptLogo.current = hasLogo ? { keptAt: now, image } : null
    awaitedHere.current = isLeaving ? now : null
    setResult(null)
    setIsPutOff(false)
    // Before the preset that needs it. Blocked storage only loses it on a reload.
    await (hasLogo ? tourLogoStore.write(image) : tourLogoStore.clear()).catch((error: unknown) => console.error('Could not keep the tour logo:', error))
    pendingPreset.write(pending)
  }, [])

  const flush = useCallback(async (): Promise<void> => {
    const viewer = latest.current.viewerId
    if (viewer === null) return
    const authorize = async (): Promise<{ Authorization: string }> => {
      const token = await latest.current.getToken()
      // Signed out, or in as somebody else, since it started: it is not theirs to save.
      if (!token || latest.current.viewerId !== viewer) throw new Error('Not signed in anymore')
      return { Authorization: `Bearer ${token}` }
    }
    // Also the one this page kept, should another tab have saved it before this one heard of the sign-in.
    const awaited = pendingPreset.read()?.keptAt ?? awaitedHere.current
    awaitedHere.current = null
    setIsSaving(true)
    setResult(null)
    try {
      const next = await flushPendingPreset({
        store: pendingPreset,
        lock: withLock,
        readAccount: async () => (await axios.get<{ entitlements?: Entitlements; usage?: Usage }>('/api/me', { headers: await authorize(), timeout: TIMEOUT_MS })).data,
        isNewAccount: () => latest.current.isNewAccount,
        trackAccount: () => trackEvent({ name: 'Account created from tour' }),
        readLogo: async ({ keptAt }) => (keptLogo.current?.keptAt === keptAt ? keptLogo.current.image : tourLogoStore.read()),
        uploadLogo: async (logo) => {
          const headers = { ...await authorize(), 'Content-Type': logo.type || 'image/png' }
          const { data } = await axios.post<{ url: string }>('/api/uploadParticle', logo, { headers, timeout: TIMEOUT_MS })
          uploaded.current.set(logo, data.url)
          // The pickers fetched the uploads before this one, or will have by now.
          void uploadLibrary.load(viewer, latest.current.getToken, true)
          return data.url
        },
        dropLogo: tourLogoStore.clear,
        save: async ({ name, config, sourcePresetId, tourSave }) => {
          const body = { name, pack: '', config, force: false, sourcePresetId, tourSave }
          return (await axios.post<SavedAnswer>('/api/savePreset', body, { headers: await authorize(), timeout: TIMEOUT_MS })).data
        },
      }, awaited)
      if (latest.current.viewerId !== viewer) return
      if (next.status === 'saved') tour.finishSave(next.pending.bowsOut === true)
      // Before the load, which can fail or take long: what waits for the result (the plans) doesn't depend on it.
      setResult(next)
      if (next.status !== 'saved') return
      await latest.current.onSaved(next.saved, next.pending.config)
        .catch((error: unknown) => console.error('Could not load the preset saved from the tour:', error))
    } finally {
      setIsSaving(false)
    }
  }, [])

  const save = useCallback<TourSave['save']>(async (name) => {
    const pending = pendingPreset.read()
    if (name !== undefined && pending) pendingPreset.update(pending.keptAt, { name })
    await flight(latest.current.viewerId, flush)
  }, [flight, flush])

  useEffect(() => {
    setResult(null)
    setIsPutOff(false)
    const pending = viewerId === null ? null : pendingPreset.read()
    if (!pending) return
    if (isSigningUp(pending)) void save()
    // That sign-up was given up. Saved from the eye's offer, it is no longer the end of a tour.
    else if (pending.bowsOut) pendingPreset.update(pending.keptAt, { bowsOut: undefined })
  }, [viewerId, save])

  const putOff = useCallback((): void => setIsPutOff(true), [])

  const discard = useCallback((): void => {
    const pending = pendingPreset.read()
    if (pending) pendingPreset.clear(pending.keptAt)
    keptLogo.current = null
    setResult(null)
    void tourLogoStore.clear().catch((error: unknown) => console.error('Could not clear the tour logo:', error))
  }, [])

  /** A save the visitor pressed for, so its preset may load over the look as it is now. */
  const saveAsked = useCallback<TourSave['save']>(async (name) => {
    lookLoad.mark(latest.current.readLook().shown)
    await save(name)
  }, [save])

  useEffect(() => {
    const note = (): void => lookLoad.note(() => latest.current.readLook().shown)
    window.addEventListener('pointerdown', note, true)
    window.addEventListener('keydown', note, true)
    return () => {
      window.removeEventListener('pointerdown', note, true)
      window.removeEventListener('keydown', note, true)
    }
  }, [])

  // Another tab may have saved it already, which leaves nothing pending to start a save here.
  useEffect(() => {
    if (viewerId !== null && awaitedHere.current !== null && !pendingPreset.read()) void save()
  }, [viewerId, save])

  return useMemo(() => ({ isSaving, result, isPutOff, keep, save: saveAsked, putOff, discard }), [isSaving, result, isPutOff, keep, saveAsked, putOff, discard])
}
