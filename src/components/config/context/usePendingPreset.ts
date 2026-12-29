import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import axios from 'axios'

import type { StoredConfig } from '../../../config/storedConfig'
import type { Entitlements, Usage } from '../../../config/plans.config'
import { tour, tourLogo } from '../../../tour/tour'
import { isSigningUp, type PendingPreset, pendingPreset } from '../../../utils/pendingPreset'
import { tourLogoStore } from '../../../utils/tourLogoStore'
import { type FlushResult, flushPendingPreset, type SavedAnswer } from './flushPendingPreset'

const LOCK_NAME = 'fractaleyez-pending-preset'
/** Long enough for a cold start and an upload. A request that hangs would keep the other tabs waiting. */
const TIMEOUT_MS = 30_000

/** Another tab waits for its turn. Without the API (an address that isn't https) the server still takes only one tour save. */
const withLock = async <T,>(run: () => Promise<T>): Promise<T> => {
  if (!navigator.locks) return run()
  return navigator.locks.request(LOCK_NAME, run)
}

/** The look to keep: the live config as presets store it, read before anything is waited for. */
export type LiveLook = { config: StoredConfig; logo: string | undefined; sourcePresetId: string | undefined }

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
  getToken: () => Promise<string | null>
  readLook: () => LiveLook
  /** It is in the account now: re-reads the lists and the usage, and loads it. */
  onSaved: (saved: SavedAnswer, config: Record<string, unknown>) => Promise<void>
}

/** Ends the tour, if it is still on its save step. That ends the Types' unlock too. */
const finishTour = (): void => {
  const { status, step } = tour.getSnapshot()
  if (status === 'active' && step.id === 'save') tour.next()
}

/** The look from the tour on its way to an account (utils/pendingPreset.ts). A sign-in that ends the sign-up it waits for saves it, also after a redirect. */
export const usePendingPreset = ({ viewerId, getToken, readLook, onSaved }: PendingPresetInput): TourSave => {
  const [isSaving, setIsSaving] = useState(false)
  const [result, setResult] = useState<FlushResult | null>(null)
  const [isPutOff, setIsPutOff] = useState(false)
  // A save outlasts renders, so it reads the latest.
  const latest = useRef({ viewerId, getToken, readLook, onSaved })
  useLayoutEffect(() => {
    latest.current = { viewerId, getToken, readLook, onSaved }
  })
  // The image as well as in IndexedDB, which the browser may block.
  const keptLogo = useRef<{ keptAt: number; image: Blob } | null>(null)
  // Where an image from this page went, so keeping the look again under another name uploads nothing.
  const uploaded = useRef(new WeakMap<Blob, string>())
  const running = useRef<Promise<void> | null>(null)

  const keep = useCallback<TourSave['keep']>(async (name, { isSigningUp: isLeaving = false, wantsPlans = false } = {}) => {
    const { config, logo, sourcePresetId } = latest.current.readLook()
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
      ...(isLeaving && { signUpAt: now }),
      ...(wantsPlans && { wantsPlans }),
    }
    keptLogo.current = hasLogo ? { keptAt: now, image } : null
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
    setIsSaving(true)
    setResult(null)
    try {
      const next = await flushPendingPreset({
        store: pendingPreset,
        lock: withLock,
        readAccount: async () => (await axios.get<{ entitlements?: Entitlements; usage?: Usage }>('/api/me', { headers: await authorize(), timeout: TIMEOUT_MS })).data,
        readLogo: async ({ keptAt }) => (keptLogo.current?.keptAt === keptAt ? keptLogo.current.image : tourLogoStore.read()),
        uploadLogo: async (logo) => {
          const headers = { ...await authorize(), 'Content-Type': logo.type || 'image/png' }
          const { data } = await axios.post<{ url: string }>('/api/uploadParticle', logo, { headers, timeout: TIMEOUT_MS })
          uploaded.current.set(logo, data.url)
          return data.url
        },
        dropLogo: tourLogoStore.clear,
        save: async ({ name, config, sourcePresetId, tourSave }) => {
          const body = { name, pack: '', config, force: false, sourcePresetId, tourSave }
          return (await axios.post<SavedAnswer>('/api/savePreset', body, { headers: await authorize(), timeout: TIMEOUT_MS })).data
        },
      })
      if (latest.current.viewerId !== viewer) return
      if (next.status === 'saved') {
        finishTour()
        await latest.current.onSaved(next.saved, next.pending.config)
      }
      setResult(next)
    } finally {
      setIsSaving(false)
    }
  }, [])

  const save = useCallback<TourSave['save']>(async (name) => {
    const pending = pendingPreset.read()
    if (name !== undefined && pending) pendingPreset.update(pending.keptAt, { name })
    running.current ??= flush().finally(() => {
      running.current = null
    })
    await running.current
  }, [flush])

  useEffect(() => {
    setResult(null)
    setIsPutOff(false)
    const pending = viewerId === null ? null : pendingPreset.read()
    if (pending && isSigningUp(pending)) void save()
  }, [viewerId, save])

  const putOff = useCallback((): void => setIsPutOff(true), [])

  const discard = useCallback((): void => {
    const pending = pendingPreset.read()
    if (pending) pendingPreset.clear(pending.keptAt)
    keptLogo.current = null
    setResult(null)
    void tourLogoStore.clear().catch((error: unknown) => console.error('Could not clear the tour logo:', error))
  }, [])

  return useMemo(() => ({ isSaving, result, isPutOff, keep, save, putOff, discard }), [isSaving, result, isPutOff, keep, save, putOff, discard])
}
