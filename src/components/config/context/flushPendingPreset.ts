import axios from 'axios'

import { configDefaults } from '../../../config/configDefaults'
import { type Entitlements, hasRoomFor, isPremiumOptionRefusal, isPremiumPreviewRefusal, isQuotaExceeded, PREMIUM_PREVIEW_MESSAGE, quotaMessage, type Usage } from '../../../config/plans.config'
import type { PendingPreset, PendingPresetStore, SavedAnswer } from '../../../utils/pendingPreset'
import { isNameConflict } from '../../../utils/presetLabel'

export type { SavedAnswer }

export type FlushDeps = {
  store: Pick<PendingPresetStore, 'read' | 'update' | 'clear' | 'noteSaved' | 'readSaved'>
  /** One at a time, across tabs. */
  lock: <T>(run: () => Promise<T>) => Promise<T>
  /** Also creates the user, the first time. */
  readAccount: () => Promise<{ entitlements?: Entitlements; usage?: Usage }>
  /** Whether the account was made by the sign-in that is on now. */
  isNewAccount: () => boolean
  trackAccount: () => void
  readLogo: (pending: PendingPreset) => Promise<Blob | null>
  uploadLogo: (logo: Blob) => Promise<string>
  dropLogo: () => Promise<void>
  save: (pending: PendingPreset) => Promise<SavedAnswer>
}

/** Everything but `saved` leaves the pending preset as it is. */
export type FlushResult =
  /** There is none. */
  | { status: 'none' }
  | { status: 'saved'; pending: PendingPreset; saved: SavedAnswer }
  | { status: 'nameTaken'; message: string }
  /** The plan doesn't allow it: the quota is used up, or the tour allowance is. */
  | { status: 'upgrade'; message: string }
  /** The server won't take it as it is, so trying again changes nothing. */
  | { status: 'refused'; message: string }
  | { status: 'failed'; message: string }

const NAME_TAKEN = 'You already have a preset with that name. Pick another.'
const NAME_TOO_CLOSE = 'That name is too close to another preset\'s. Pick another.'
const FAILED = 'It could not be saved. It is still kept on this device, so you can try again.'

/** Answers that don't change on another try. A 401, 408 or 429 can. */
const PERMANENT = [400, 403, 413, 415, 422]

const reasonOf = (data: unknown): string | null =>
  typeof data === 'object' && data !== null && 'error' in data && typeof data.error === 'string' && data.error ? data.error : null

const failureOf = (error: unknown): FlushResult => {
  const { status, data }: { status?: number; data?: unknown } = axios.isAxiosError(error) ? error.response ?? {} : {}
  if (isNameConflict(data)) return { status: 'nameTaken', message: NAME_TOO_CLOSE }
  if (status === 409) return { status: 'nameTaken', message: NAME_TAKEN }
  if (isQuotaExceeded(data)) return { status: 'upgrade', message: quotaMessage(data) }
  if (isPremiumPreviewRefusal(data)) return { status: 'upgrade', message: PREMIUM_PREVIEW_MESSAGE }
  if (isPremiumOptionRefusal(data)) return { status: 'upgrade', message: data.error }
  console.error('Could not save the preset from the tour:', error)
  const reason = reasonOf(data)
  if (status !== undefined && PERMANENT.includes(status) && reason !== null) return { status: 'refused', message: reason }
  return { status: 'failed', message: FAILED }
}

/** An account is made and signed in to in one go. Both times are the server's, so the visitor's clock doesn't matter. */
const SIGN_UP_MS = 60 * 1000

/** Whether an account was made by the sign-in that started its session. Somebody who had one already signs in long after it was made. */
export const isMadeBySession = (accountAt: Date | null | undefined, sessionAt: Date | null | undefined): boolean =>
  !!accountAt && !!sessionAt && sessionAt.getTime() - accountAt.getTime() < SIGN_UP_MS

/** Reports an account made to save the tour's look, once. `bowsOut` marks a sign-up from the save step that wasn't given up. */
const trackNewAccount = (pending: PendingPreset, { store, isNewAccount, trackAccount }: FlushDeps): void => {
  if (!pending.bowsOut || pending.isAccountTracked || !isNewAccount()) return
  store.update(pending.keptAt, { isAccountTracked: true })
  trackAccount()
}

const withLogo = (config: Record<string, unknown>, sprite: readonly string[]): Record<string, unknown> => ({ ...config, logo: { ...Object(config.logo), sprite } })

/** Uploads the logo, once: the pending preset has its address from here on, so trying again doesn't use up another upload. */
const placeLogo = async (pending: PendingPreset, { store, readLogo, uploadLogo, dropLogo }: FlushDeps): Promise<PendingPreset> => {
  if (!pending.hasLogo) return pending
  // The browser may have dropped the image, or never kept it. The rest of the look is still worth saving.
  const logo = await readLogo(pending).catch((error: unknown) => {
    console.error('Could not read the tour logo:', error)
    return null
  })
  const sprite = logo ? [await uploadLogo(logo)] : configDefaults.logo.sprite.value
  const changes = { config: withLogo(pending.config, sprite), hasLogo: false }
  store.update(pending.keptAt, changes)
  await dropLogo().catch((error: unknown) => console.error('Could not clear the tour logo:', error))
  return { ...pending, ...changes }
}

/**
 * Saves the pending preset to the account that is signed in, and forgets it once it is. `awaited` is the one the caller expects to find:
 * when another tab saved it first, this one gets that save's answer.
 */
export const flushPendingPreset = (deps: FlushDeps, awaited: number | null = deps.store.read()?.keptAt ?? null): Promise<FlushResult> => deps.lock(async () => {
  // Read inside the lock: another tab may just have saved it.
  const pending = deps.store.read()
  if (!pending) {
    const elsewhere = awaited === null ? null : deps.store.readSaved(awaited)
    return elsewhere ? { status: 'saved', ...elsewhere } : { status: 'none' }
  }
  try {
    const { entitlements = null, usage = null } = await deps.readAccount()
    trackNewAccount(pending, deps)
    // Before the upload, which would be used up for nothing.
    if (pending.hasLogo && entitlements && !hasRoomFor(entitlements, usage, 'savedPresets')) {
      return { status: 'upgrade', message: quotaMessage({ quota: 'savedPresets', limit: entitlements.quotas.savedPresets ?? 0, plan: entitlements.plan }) }
    }
    const ready = await placeLogo(pending, deps)
    const saved = await deps.save(ready)
    deps.store.noteSaved({ pending: ready, saved })
    deps.store.clear(pending.keptAt)
    return { status: 'saved', pending: ready, saved }
  } catch (error) {
    return failureOf(error)
  }
})
