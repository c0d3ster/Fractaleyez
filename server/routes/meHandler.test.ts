import type { Request, Response } from 'express'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AuthUnauthorizedError, verifyAuth } from '../auth.js'
import { userService } from '../services/UserService.js'
import { IUser } from '../models/User.js'
import { entitlementService } from '../services/EntitlementService.js'
import { meHandler, updateMeHandler } from './meHandler.js'

vi.mock('../auth.js', () => ({
  AuthUnauthorizedError: class AuthUnauthorizedError extends Error {},
  verifyAuth: vi.fn(),
}))
vi.mock('../services/EntitlementService.js', () => ({
  entitlementService: { getUsage: vi.fn() },
}))
vi.mock('../services/UserService.js', () => ({
  userService: {
    getOrCreateUser: vi.fn(),
    updateSettings: vi.fn(),
  },
}))

const makeRes = (): Response & { statusCode: number; body: unknown } => {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code
      return res
    },
    json(body: unknown) {
      res.body = body
      return res
    },
  }
  return res as unknown as Response & { statusCode: number; body: unknown }
}

const makeReq = (authorization = 'Bearer valid-token', body: unknown = {}): Request =>
  ({ headers: { authorization }, body }) as unknown as Request

describe('meHandler', () => {
  const usage = { savedPresets: 2, particleUploads: 1, privatePacks: 0, publicPacks: 0 }

  beforeEach(() => {
    vi.mocked(entitlementService.getUsage).mockReset().mockResolvedValue(usage)
    vi.mocked(verifyAuth).mockReset().mockResolvedValue('user_123')
    vi.mocked(userService.getOrCreateUser).mockReset().mockResolvedValue({
      clerkId: 'user_123',
      displayName: 'Ada Lovelace',
      settings: {},
    } as unknown as IUser)
  })

  it('rejects when unauthenticated', async () => {
    vi.mocked(verifyAuth).mockRejectedValueOnce(new AuthUnauthorizedError())
    const res = makeRes()
    await meHandler(makeReq(), res)
    expect(res.statusCode).toBe(401)
    expect(userService.getOrCreateUser).not.toHaveBeenCalled()
  })

  it('lazily creates/fetches the user doc for the authenticated clerkId', async () => {
    const res = makeRes()
    await meHandler(makeReq(), res)
    expect(userService.getOrCreateUser).toHaveBeenCalledWith('user_123')
    expect(res.statusCode).toBe(200)
    expect(res.body).toMatchObject({ clerkId: 'user_123', displayName: 'Ada Lovelace', settings: {}, isAdmin: false, plan: 'free' })
  })

  it('reports isAdmin true only when the user doc has it set', async () => {
    vi.mocked(userService.getOrCreateUser).mockResolvedValueOnce({
      clerkId: 'user_123',
      displayName: 'Ada Lovelace',
      settings: {},
      isAdmin: true,
    } as unknown as IUser)
    const res = makeRes()
    await meHandler(makeReq(), res)
    expect(res.body).toMatchObject({ isAdmin: true })
    expect((res.body as { entitlements: { quotas: { savedPresets: unknown } } }).entitlements.quotas.savedPresets).toBeNull()
  })

  it('returns the plan\'s entitlements and what the user has used, for the client\'s locks', async () => {
    vi.mocked(userService.getOrCreateUser).mockResolvedValueOnce({ clerkId: 'user_123', displayName: '', settings: {}, plan: 'tier1' } as unknown as IUser)
    const res = makeRes()
    await meHandler(makeReq(), res)
    expect(res.body).toMatchObject({ plan: 'tier1', usage, entitlements: { plan: 'tier1', quotas: { savedPresets: 15 }, features: { builtInPremiumPacks: true } } })
  })

  it('returns 500 without leaking internals when the upsert fails', async () => {
    vi.mocked(userService.getOrCreateUser).mockRejectedValueOnce(new Error('mongo down'))
    const res = makeRes()
    await meHandler(makeReq(), res)
    expect(res.statusCode).toBe(500)
  })
})

describe('updateMeHandler', () => {
  beforeEach(() => {
    vi.mocked(verifyAuth).mockReset().mockResolvedValue('user_123')
    vi.mocked(userService.updateSettings).mockReset().mockResolvedValue({
      clerkId: 'user_123',
      displayName: 'Ada Lovelace',
      settings: { crossfadeDurationMs: 500 },
    } as unknown as IUser)
  })

  it('rejects when unauthenticated', async () => {
    vi.mocked(verifyAuth).mockRejectedValueOnce(new AuthUnauthorizedError())
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { crossfadeDurationMs: 500 }), res)
    expect(res.statusCode).toBe(401)
    expect(userService.updateSettings).not.toHaveBeenCalled()
  })

  it('persists a valid crossfadeDurationMs patch', async () => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { crossfadeDurationMs: 500 }), res)
    expect(userService.updateSettings).toHaveBeenCalledWith('user_123', { crossfadeDurationMs: 500 })
    expect(res.statusCode).toBe(200)
  })

  it('rejects a crossfadeDurationMs outside the allowed range', async () => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { crossfadeDurationMs: 6000 }), res)
    expect(res.statusCode).toBe(400)
    expect(userService.updateSettings).not.toHaveBeenCalled()
  })

  it('rejects a data: URL for logoParticle', async () => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { logoParticle: 'data:image/png;base64,abc' }), res)
    expect(res.statusCode).toBe(400)
    expect(userService.updateSettings).not.toHaveBeenCalled()
  })

  it('accepts a valid logoParticle URL', async () => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { logoParticle: 'https://cdn.example.com/logo.png' }), res)
    expect(userService.updateSettings).toHaveBeenCalledWith('user_123', { logoParticle: 'https://cdn.example.com/logo.png' })
    expect(res.statusCode).toBe(200)
  })

  it('persists a boolean showHotkeys patch and refuses anything else', async () => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { showHotkeys: true }), res)
    expect(userService.updateSettings).toHaveBeenCalledWith('user_123', { showHotkeys: true })
    const bad = makeRes()
    await updateMeHandler(makeReq(undefined, { showHotkeys: 'yes' }), bad)
    expect(bad.statusCode).toBe(400)
  })

  it('persists a boolean skipRedZoneWarning patch', async () => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { skipRedZoneWarning: true }), res)
    expect(userService.updateSettings).toHaveBeenCalledWith('user_123', { skipRedZoneWarning: true })
    expect(res.statusCode).toBe(200)
  })

  it('ignores isAdmin alongside valid fields so it can never be self-granted', async () => {
    vi.mocked(userService.updateSettings).mockResolvedValue({ clerkId: 'user_123', displayName: '', settings: {} } as unknown as IUser)
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { crossfadeDurationMs: 500, isAdmin: true }), res)
    expect(userService.updateSettings).toHaveBeenCalledWith('user_123', { crossfadeDurationMs: 500 })
  })

  it('rejects a body that only carries isAdmin', async () => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { isAdmin: true }), res)
    expect(res.statusCode).toBe(400)
    expect(userService.updateSettings).not.toHaveBeenCalled()
  })

  it.each(['auto', 'saver', 'balanced', 'quality', 'ultra'])('persists a %s quality patch', async (quality) => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { quality }), res)
    expect(userService.updateSettings).toHaveBeenCalledWith('user_123', { quality })
    expect(res.statusCode).toBe(200)
  })

  it.each(['low', '', 3, null])('rejects the quality value %s', async (quality) => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { quality }), res)
    expect(res.statusCode).toBe(400)
    expect(userService.updateSettings).not.toHaveBeenCalled()
  })

  it.each(['full', 'limited', 'none'])('persists a %s onScreenControls patch', async (onScreenControls) => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { onScreenControls }), res)
    expect(userService.updateSettings).toHaveBeenCalledWith('user_123', { onScreenControls })
    expect(res.statusCode).toBe(200)
  })

  it.each(['Full', 'minimal', '', 1, null])('rejects the onScreenControls value %s', async (onScreenControls) => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { onScreenControls }), res)
    expect(res.statusCode).toBe(400)
    expect(userService.updateSettings).not.toHaveBeenCalled()
  })

  it('rejects a non-boolean skipRedZoneWarning', async () => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { skipRedZoneWarning: 'yes' }), res)
    expect(res.statusCode).toBe(400)
    expect(userService.updateSettings).not.toHaveBeenCalled()
  })

  it('accepts a valid hud.enabledFreqBands patch', async () => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { hud: { enabledFreqBands: [true, false] } }), res)
    expect(userService.updateSettings).toHaveBeenCalledWith('user_123', { hud: { enabledFreqBands: [true, false] } })
    expect(res.statusCode).toBe(200)
  })

  it('rejects a hud payload with non-boolean band entries', async () => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { hud: { enabledFreqBands: ['yes'] } }), res)
    expect(res.statusCode).toBe(400)
    expect(userService.updateSettings).not.toHaveBeenCalled()
  })

  it('rejects an empty patch', async () => {
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, {}), res)
    expect(res.statusCode).toBe(400)
    expect(userService.updateSettings).not.toHaveBeenCalled()
  })

  it('returns 500 without leaking internals when the update fails', async () => {
    vi.mocked(userService.updateSettings).mockRejectedValueOnce(new Error('mongo down'))
    const res = makeRes()
    await updateMeHandler(makeReq(undefined, { crossfadeDurationMs: 500 }), res)
    expect(res.statusCode).toBe(500)
  })
})
