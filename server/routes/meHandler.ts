import type { Request, Response } from 'express'
import { AuthUnauthorizedError, verifyAuth } from '../auth.js'
import { userService } from '../services/UserService.js'
import { UserSettings } from '../models/User.js'
import { getEntitlements } from '../services/entitlements.js'
import { entitlementService } from '../services/EntitlementService.js'

// Mirrors src/config/visualizer.config.ts's PARTICLE_CROSSFADE_DURATION_MIN_MS/MAX_MS.
const CROSSFADE_DURATION_MIN_MS = 0
const CROSSFADE_DURATION_MAX_MS = 5000
// Comfortably above an R2 object URL's length; just a ceiling against garbage input.
const MAX_LOGO_PARTICLE_URL_LENGTH = 2048
// Mirrors src/config/quality.config.ts's QUALITY_SETTINGS.
const QUALITY_SETTINGS = ['auto', 'saver', 'balanced', 'quality', 'ultra']
// Mirrors src/config/mobileControls.config.ts's CONTROLS_MODES.
const CONTROLS_MODES = ['full', 'limited', 'none']
// Mirrors FrequencyHud.tsx's VISIBLE_BANDS plus headroom for hidden high bands.
const MAX_HUD_FREQ_BANDS = 16

const isValidLogoParticle = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= MAX_LOGO_PARTICLE_URL_LENGTH &&
  !value.startsWith('data:')

const isValidHud = (value: unknown): value is NonNullable<UserSettings['hud']> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const candidate = value as Record<string, unknown>
  if (!('enabledFreqBands' in candidate)) return true
  const bands = candidate.enabledFreqBands
  return Array.isArray(bands) && bands.length <= MAX_HUD_FREQ_BANDS && bands.every((b) => typeof b === 'boolean')
}

export const meHandler = async (req: Request, res: Response): Promise<void> => {
  let clerkId: string
  try {
    clerkId = await verifyAuth(req.headers.authorization)
  } catch (err) {
    if (err instanceof AuthUnauthorizedError) {
      res.status(401).json({ error: 'Unauthorized' })
      return
    }
    console.error('me auth failed:', err)
    res.status(500).json({ error: 'Internal server error' })
    return
  }

  try {
    const [user, usage] = await Promise.all([userService.getOrCreateUser(clerkId), entitlementService.getUsage(clerkId)])
    const isAdmin = user.isAdmin === true
    res.status(200).json({
      clerkId: user.clerkId,
      displayName: user.displayName,
      settings: user.settings,
      // Read-only here: the flag is only ever set directly in Mongo. The client uses it to hide admin-only UI; the server still enforces it on write.
      isAdmin,
      // Read-only, written by BillingService.reconcile. The server enforces these on every create; the client only shows locks.
      plan: user.plan ?? 'free',
      entitlements: getEntitlements(user.plan ?? 'free', { isAdmin }),
      usage,
    })
  } catch (err) {
    console.error('Failed to get or create user', err)
    res.status(500).json({ error: 'Internal server error' })
  }
}

export const updateMeHandler = async (req: Request, res: Response): Promise<void> => {
  let clerkId: string
  try {
    clerkId = await verifyAuth(req.headers.authorization)
  } catch (err) {
    if (err instanceof AuthUnauthorizedError) {
      res.status(401).json({ error: 'Unauthorized' })
      return
    }
    console.error('me auth failed:', err)
    res.status(500).json({ error: 'Internal server error' })
    return
  }

  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {}
  const patch: Partial<UserSettings> = {}

  if ('crossfadeDurationMs' in body) {
    const value = body.crossfadeDurationMs
    if (typeof value !== 'number' || !Number.isFinite(value) || value < CROSSFADE_DURATION_MIN_MS || value > CROSSFADE_DURATION_MAX_MS) {
      res.status(400).json({ error: `crossfadeDurationMs must be a number between ${CROSSFADE_DURATION_MIN_MS} and ${CROSSFADE_DURATION_MAX_MS}` })
      return
    }
    patch.crossfadeDurationMs = value
  }

  if ('logoParticle' in body) {
    if (!isValidLogoParticle(body.logoParticle)) {
      res.status(400).json({ error: 'logoParticle must be a non-empty URL string (not a data: URL)' })
      return
    }
    patch.logoParticle = body.logoParticle
  }

  if ('skipRedZoneWarning' in body) {
    if (typeof body.skipRedZoneWarning !== 'boolean') {
      res.status(400).json({ error: 'skipRedZoneWarning must be a boolean' })
      return
    }
    patch.skipRedZoneWarning = body.skipRedZoneWarning
  }

  if ('showHotkeys' in body) {
    if (typeof body.showHotkeys !== 'boolean') {
      res.status(400).json({ error: 'showHotkeys must be a boolean' })
      return
    }
    patch.showHotkeys = body.showHotkeys
  }

  if ('quality' in body) {
    const { quality } = body
    if (typeof quality !== 'string' || !QUALITY_SETTINGS.includes(quality)) {
      res.status(400).json({ error: `quality must be one of: ${QUALITY_SETTINGS.join(', ')}` })
      return
    }
    patch.quality = quality
  }

  if ('onScreenControls' in body) {
    const { onScreenControls } = body
    if (typeof onScreenControls !== 'string' || !CONTROLS_MODES.includes(onScreenControls)) {
      res.status(400).json({ error: `onScreenControls must be one of: ${CONTROLS_MODES.join(', ')}` })
      return
    }
    patch.onScreenControls = onScreenControls
  }

  if ('hud' in body) {
    if (!isValidHud(body.hud)) {
      res.status(400).json({ error: 'hud.enabledFreqBands must be an array of booleans' })
      return
    }
    patch.hud = body.hud
  }

  if (Object.keys(patch).length === 0) {
    res.status(400).json({ error: 'No valid settings fields provided' })
    return
  }

  try {
    const user = await userService.updateSettings(clerkId, patch)
    res.status(200).json({ clerkId: user.clerkId, displayName: user.displayName, settings: user.settings })
  } catch (err) {
    console.error('Failed to update user settings', err)
    res.status(500).json({ error: 'Internal server error' })
  }
}
