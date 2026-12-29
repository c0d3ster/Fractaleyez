import { Entitlements, Usage, hasRoomFor, quotaMessage } from '../../config/plans.config'

// Mirrors the server's MAX_UPLOAD_BYTES in uploadParticleHandler.ts. The check only saves a round trip, the server enforces its own limit.
export const MAX_DATA_URL_BYTES = 2 * 1024 * 1024
export const SIGN_IN_MESSAGE = 'Sign in to upload a custom particle.'
export const UPLOAD_FAILED_MESSAGE = 'Could not upload this image.'

type SpriteFileCheck = {
  file: Pick<File, 'type' | 'size'>
  isSignedIn: boolean
  /** Takes one without an account (the logo step of the tour). */
  isGuestAllowed?: boolean
  entitlements: Entitlements | null
  usage: Usage | null
  /** Why the picker can't take another image right now (the particle list is full). */
  blockedReason?: string
}

/** `promptUpgrade`: the sign-in / upgrade prompt opens along with the inline error. */
export type SpriteFileRefusal = { message: string; promptUpgrade: boolean }

/** Why a picked or dropped file can't be uploaded, or null when it can. */
export const refuseSpriteFile = ({ file, isSignedIn, isGuestAllowed = false, entitlements, usage, blockedReason }: SpriteFileCheck): SpriteFileRefusal | null => {
  if (!file.type.startsWith('image/')) return { message: UPLOAD_FAILED_MESSAGE, promptUpgrade: false }
  if (!isSignedIn && !isGuestAllowed) return { message: SIGN_IN_MESSAGE, promptUpgrade: true }
  if (entitlements && !hasRoomFor(entitlements, usage, 'particleUploads')) {
    const message = quotaMessage({ quota: 'particleUploads', limit: entitlements.quotas.particleUploads ?? 0, plan: entitlements.plan })
    return { message, promptUpgrade: true }
  }
  if (blockedReason !== undefined) return { message: blockedReason, promptUpgrade: false }
  if (file.size > MAX_DATA_URL_BYTES) {
    return { message: `Image is too large (max ${MAX_DATA_URL_BYTES / (1024 * 1024)} MB per file).`, promptUpgrade: false }
  }
  return null
}
