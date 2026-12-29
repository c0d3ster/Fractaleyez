import { describe, expect, it } from 'vitest'
import { Entitlements, Usage } from '../../config/plans.config'
import { MAX_DATA_URL_BYTES, SIGN_IN_MESSAGE, UPLOAD_FAILED_MESSAGE, refuseSpriteFile } from './spriteFileCheck'

const entitlements: Entitlements = {
  plan: 'free',
  quotas: { savedPresets: 3, particleUploads: 3, privatePacks: 1, publicPacks: 0 },
  features: { builtInPremiumPacks: false, allPacks: false, customFractalPath: false, allOptions: false },
}
const usageOf = (particleUploads: number): Usage => ({ savedPresets: 0, particleUploads, privatePacks: 0, publicPacks: 0 })
const image = { type: 'image/png', size: 1024 }
const signedIn = { file: image, isSignedIn: true, entitlements, usage: usageOf(0) }

describe('refuseSpriteFile', () => {
  it('accepts an image within the limits', () => {
    expect(refuseSpriteFile(signedIn)).toBeNull()
    expect(refuseSpriteFile({ ...signedIn, file: { ...image, size: MAX_DATA_URL_BYTES } })).toBeNull()
  })

  it.each(['application/pdf', 'text/plain', ''])('refuses a file of type "%s" with the upload error', (type) => {
    expect(refuseSpriteFile({ ...signedIn, file: { type, size: 10 } })).toEqual({ message: UPLOAD_FAILED_MESSAGE, promptUpgrade: false })
  })

  it('asks a signed-out user to sign in', () => {
    expect(refuseSpriteFile({ file: image, isSignedIn: false, entitlements: null, usage: null })).toEqual({ message: SIGN_IN_MESSAGE, promptUpgrade: true })
  })

  it('takes one image without an account where the picker allows it, within the same limits', () => {
    const guest = { file: image, isSignedIn: false, isGuestAllowed: true, entitlements: null, usage: null }
    expect(refuseSpriteFile(guest)).toBeNull()
    expect(refuseSpriteFile({ ...guest, file: { ...image, size: MAX_DATA_URL_BYTES + 1 } })?.message).toContain('too large')
    expect(refuseSpriteFile({ ...guest, file: { type: 'text/plain', size: 10 } })?.message).toBe(UPLOAD_FAILED_MESSAGE)
  })

  it('prompts an upgrade at the upload quota', () => {
    const refusal = refuseSpriteFile({ ...signedIn, usage: usageOf(3) })
    expect(refusal?.promptUpgrade).toBe(true)
    expect(refusal?.message).toContain('3 particle uploads')
  })

  it('says why when the list is full', () => {
    expect(refuseSpriteFile({ ...signedIn, blockedReason: 'Max 4 particles reached' })).toEqual({ message: 'Max 4 particles reached', promptUpgrade: false })
  })

  it('refuses a file over the size limit', () => {
    expect(refuseSpriteFile({ ...signedIn, file: { ...image, size: MAX_DATA_URL_BYTES + 1 } })?.message).toContain('too large (max 2 MB')
  })
})
