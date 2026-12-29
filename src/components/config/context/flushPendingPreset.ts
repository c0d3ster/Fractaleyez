import axios from 'axios'

import { configDefaults } from '../../../config/configDefaults'
import { type Entitlements, hasRoomFor, isPremiumOptionRefusal, isPremiumPreviewRefusal, isQuotaExceeded, PREMIUM_PREVIEW_MESSAGE, quotaMessage, type Usage } from '../../../config/plans.config'
import type { PendingPreset, PendingPresetStore } from '../../../utils/pendingPreset'
import { isNameConflict } from '../../../utils/presetLabel'

export type SavedAnswer = { id: string; name: string; updatedAt?: string | null; isOwn?: boolean }

export type FlushDeps = {
  store: Pick<PendingPresetStore, 'read' | 'update' | 'clear'>
  /** One at a time, across tabs. */
  lock: <T>(run: () => Promise<T>) => Promise<T>
  /** Also creates the user, the first time. */
  readAccount: () => Promise<{ entitlements?: Entitlements; usage?: Usage }>
  readLogo: (pending: PendingPreset) => Promise<Blob | null>
  uploadLogo: (logo: Blob) => Promise<string>
  dropLogo: () => Promise<void>
  save: (pending: PendingPreset) => Promise<SavedAnswer>
}

/** Everything but `saved` leaves the pending preset as it is. */
export type FlushResult =
  /** There is none, or another tab saved it. */
  | { status: 'none' }
  | { status: 'saved'; pending: PendingPreset; saved: SavedAnswer }
  | { status: 'nameTaken'; message: string }
  /** The plan doesn't allow it: the quota is used up, or the tour allowance is. */
  | { status: 'upgrade'; message: string }
  | { status: 'failed'; message: string }

const NAME_TAKEN = 'You already have a preset with that name. Pick another.'
const NAME_TOO_CLOSE = 'That name is too close to another preset\'s. Pick another.'
const FAILED = 'It could not be saved. It is still kept on this device, so you can try again.'

const failureOf = (error: unknown): FlushResult => {
  const { status, data }: { status?: number; data?: unknown } = axios.isAxiosError(error) ? error.response ?? {} : {}
  if (isNameConflict(data)) return { status: 'nameTaken', message: NAME_TOO_CLOSE }
  if (status === 409) return { status: 'nameTaken', message: NAME_TAKEN }
  if (isQuotaExceeded(data)) return { status: 'upgrade', message: quotaMessage(data) }
  if (isPremiumPreviewRefusal(data)) return { status: 'upgrade', message: PREMIUM_PREVIEW_MESSAGE }
  if (isPremiumOptionRefusal(data)) return { status: 'upgrade', message: data.error }
  console.error('Could not save the preset from the tour:', error)
  return { status: 'failed', message: FAILED }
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

/** Saves the pending preset to the account that is signed in, and forgets it once it is. */
export const flushPendingPreset = (deps: FlushDeps): Promise<FlushResult> => deps.lock(async () => {
  // Read inside the lock: another tab may just have saved it.
  const pending = deps.store.read()
  if (!pending) return { status: 'none' }
  try {
    const { entitlements = null, usage = null } = await deps.readAccount()
    // Before the upload, which would be used up for nothing.
    if (pending.hasLogo && entitlements && !hasRoomFor(entitlements, usage, 'savedPresets')) {
      return { status: 'upgrade', message: quotaMessage({ quota: 'savedPresets', limit: entitlements.quotas.savedPresets ?? 0, plan: entitlements.plan }) }
    }
    const ready = await placeLogo(pending, deps)
    const saved = await deps.save(ready)
    deps.store.clear(pending.keptAt)
    return { status: 'saved', pending: ready, saved }
  } catch (error) {
    return failureOf(error)
  }
})
