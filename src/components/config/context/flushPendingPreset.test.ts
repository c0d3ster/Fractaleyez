import { AxiosError, AxiosHeaders } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { configDefaults } from '../../../config/configDefaults'
import type { Entitlements, Usage } from '../../../config/plans.config'
import { type PendingPreset, PendingPresetStore } from '../../../utils/pendingPreset'
import { type FlushDeps, flushPendingPreset, isMadeBySession } from './flushPendingPreset'

const pending: PendingPreset = { keptAt: 100, name: 'My visual', config: { orbit: { kind: 1 }, logo: { type: 'spiral', sprite: [] } }, tourSave: true, hasLogo: false }
const withLogo: PendingPreset = { ...pending, hasLogo: true }
const image = new Blob(['logo'])
const LOGO_URL = 'https://r2.example/logo.png'

const entitlements: Entitlements = {
  plan: 'free',
  quotas: { savedPresets: 3, particleUploads: 3, privatePacks: 1, publicPacks: 0 },
  features: { builtInPremiumPacks: false, allPacks: false, customFractalPath: false, allOptions: false },
}
const usage = (savedPresets: number): Usage => ({ savedPresets, particleUploads: 0, privatePacks: 0, publicPacks: 0 })

const refusal = (status: number, data: unknown): AxiosError => {
  const config = { headers: new AxiosHeaders() }
  return new AxiosError('refused', undefined, config, undefined, { status, statusText: '', data, headers: {}, config })
}

/** One at a time, like the browser's lock. */
const makeLock = (): FlushDeps['lock'] => {
  let last: Promise<unknown> = Promise.resolve()
  return (run) => {
    const next = last.then(run)
    last = next.catch(() => undefined)
    return next
  }
}

const setup = (kept: PendingPreset | null = pending) => {
  const items = new Map<string, string>()
  const storage = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value) }, removeItem: (key: string) => { items.delete(key) } }
  const store = new PendingPresetStore(storage)
  if (kept) store.write(kept)
  const calls: string[] = []
  const note = <T>(name: string, value: T) => async (): Promise<T> => {
    calls.push(name)
    return value
  }
  const deps = {
    store,
    lock: makeLock(),
    readAccount: vi.fn<FlushDeps['readAccount']>(note('account', { entitlements, usage: usage(0) })),
    isNewAccount: vi.fn<FlushDeps['isNewAccount']>(() => true),
    trackAccount: vi.fn<FlushDeps['trackAccount']>(),
    readLogo: vi.fn<FlushDeps['readLogo']>(async () => image),
    uploadLogo: vi.fn<FlushDeps['uploadLogo']>(note('upload', LOGO_URL)),
    dropLogo: vi.fn<FlushDeps['dropLogo']>(async () => undefined),
    save: vi.fn<FlushDeps['save']>(note('save', { id: 'p1', name: 'My visual' })),
  }
  /** The same browser's next page, or its other tab. */
  const elsewhere = (): typeof deps => ({ ...deps, store: new PendingPresetStore(storage) })
  return { deps, store, calls, elsewhere }
}

describe('flushPendingPreset', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('creates the user, uploads the logo, saves with its address and forgets the pending preset', async () => {
    const { deps, store, calls } = setup(withLogo)
    const result = await flushPendingPreset(deps)
    expect(calls).toEqual(['account', 'upload', 'save'])
    const ready = { ...withLogo, hasLogo: false, config: { orbit: { kind: 1 }, logo: { type: 'spiral', sprite: [LOGO_URL] } } }
    expect(deps.save).toHaveBeenCalledWith(ready)
    expect(result).toEqual({ status: 'saved', pending: ready, saved: { id: 'p1', name: 'My visual' } })
    expect(deps.dropLogo).toHaveBeenCalled()
    expect(store.read()).toBeNull()
  })

  it('does nothing without one', async () => {
    const { deps, calls } = setup(null)
    expect(await flushPendingPreset(deps)).toEqual({ status: 'none' })
    expect(calls).toEqual([])
  })

  it('saves it once across two tabs and a reload', async () => {
    const { deps, elsewhere } = setup(withLogo)
    const results = await Promise.all([flushPendingPreset(deps), flushPendingPreset(elsewhere())])
    // The tab that had to wait gets the same answer, so it can end its save step and load the preset.
    expect(results[1]).toEqual(results[0])
    expect(results[0]).toMatchObject({ status: 'saved', saved: { id: 'p1' } })
    expect(await flushPendingPreset(elsewhere())).toEqual({ status: 'none' })
    expect(deps.save).toHaveBeenCalledTimes(1)
    expect(deps.uploadLogo).toHaveBeenCalledTimes(1)
  })

  it('gives a tab that hears of the sign-in later the answer for the one it kept, and nothing for another', async () => {
    const { deps, elsewhere } = setup()
    const first = await flushPendingPreset(deps)
    expect(await flushPendingPreset(elsewhere(), pending.keptAt)).toEqual(first)
    expect(await flushPendingPreset(elsewhere(), pending.keptAt + 1)).toEqual({ status: 'none' })
  })

  it('says why when the server will always refuse it, and only then', async () => {
    const { deps, store } = setup()
    const error = 'Only admins can create presets that use @user'
    deps.save.mockRejectedValueOnce(refusal(403, { error }))
    expect(await flushPendingPreset(deps)).toEqual({ status: 'refused', message: error })
    for (const status of [401, 429, 500]) {
      deps.save.mockRejectedValueOnce(refusal(status, { error: 'later' }))
      expect(await flushPendingPreset(deps)).toMatchObject({ status: 'failed' })
    }
    expect(store.read()).toEqual(pending)
  })

  it('keeps it when the name is taken, and uploads no second logo for the new name', async () => {
    const { deps, store } = setup(withLogo)
    deps.save.mockRejectedValueOnce(refusal(409, { error: 'Preset already exists', name: 'My visual' }))
    expect(await flushPendingPreset(deps)).toMatchObject({ status: 'nameTaken' })
    deps.save.mockRejectedValueOnce(refusal(422, { error: 'Name is too close to another preset', code: 'name_conflict' }))
    expect(await flushPendingPreset(deps)).toMatchObject({ status: 'nameTaken' })
    store.update(withLogo.keptAt, { name: 'Another' })
    expect(await flushPendingPreset(deps)).toMatchObject({ status: 'saved' })
    expect(deps.save.mock.lastCall?.[0]).toMatchObject({ name: 'Another', config: { logo: { sprite: [LOGO_URL] } } })
    expect(deps.uploadLogo).toHaveBeenCalledTimes(1)
  })

  it('keeps it when the plan refuses it', async () => {
    const { deps, store } = setup()
    const refusals = [
      { code: 'quota_exceeded', quota: 'savedPresets', limit: 3, plan: 'free', error: '' },
      { code: 'premium_option', error: 'This look uses an orbit type' },
      { code: 'premium_preview', error: '' },
    ]
    for (const body of refusals) {
      deps.save.mockRejectedValueOnce(refusal(403, body))
      expect(await flushPendingPreset(deps)).toMatchObject({ status: 'upgrade', message: expect.stringMatching(/\w/) })
    }
    expect(store.read()).toEqual(pending)
  })

  it('uses up no upload for an account with no room for the preset', async () => {
    const { deps, store } = setup(withLogo)
    deps.readAccount.mockResolvedValue({ entitlements, usage: usage(3) })
    expect(await flushPendingPreset(deps)).toMatchObject({ status: 'upgrade' })
    expect(deps.uploadLogo).not.toHaveBeenCalled()
    expect(store.read()).toEqual(withLogo)
  })

  it('keeps it, logo and all, when a request fails', async () => {
    const { deps, store } = setup(withLogo)
    deps.readAccount.mockRejectedValueOnce(new AxiosError('Network Error'))
    expect(await flushPendingPreset(deps)).toMatchObject({ status: 'failed' })
    deps.uploadLogo.mockRejectedValueOnce(new AxiosError('Network Error'))
    expect(await flushPendingPreset(deps)).toMatchObject({ status: 'failed' })
    expect(store.read()).toEqual(withLogo)
    expect(deps.dropLogo).not.toHaveBeenCalled()
  })

  it('reports an account made for it once, also when the save needs another try on another page', async () => {
    const { deps, elsewhere } = setup({ ...pending, signUpAt: 100, bowsOut: true })
    deps.readAccount.mockRejectedValueOnce(new AxiosError('Network Error'))
    await flushPendingPreset(deps)
    expect(deps.trackAccount).not.toHaveBeenCalled()
    deps.save.mockRejectedValueOnce(new AxiosError('Network Error'))
    await flushPendingPreset(deps)
    expect(await flushPendingPreset(elsewhere())).toMatchObject({ status: 'saved' })
    expect(deps.trackAccount).toHaveBeenCalledOnce()
  })

  it('reports none for an account that was there before, or a look whose sign-up was given up', async () => {
    const existing = setup({ ...pending, signUpAt: 100, bowsOut: true })
    existing.deps.isNewAccount.mockReturnValue(false)
    const givenUp = setup({ ...pending, signUpAt: 100 })
    for (const { deps } of [existing, givenUp]) {
      expect(await flushPendingPreset(deps)).toMatchObject({ status: 'saved' })
      expect(deps.trackAccount).not.toHaveBeenCalled()
    }
  })

  it('saves the rest of the look with the default logo when the image is gone', async () => {
    const { deps } = setup(withLogo)
    for (const read of [async () => null, async () => { throw new Error('blocked') }]) {
      deps.store.write(withLogo)
      deps.readLogo.mockImplementationOnce(read)
      expect(await flushPendingPreset(deps)).toMatchObject({ status: 'saved' })
      expect(deps.save.mock.lastCall?.[0].config).toMatchObject({ logo: { type: 'spiral', sprite: configDefaults.logo.sprite.value } })
    }
    expect(deps.uploadLogo).not.toHaveBeenCalled()
  })
})

describe('isMadeBySession', () => {
  it('tells a sign-up from the sign-in of somebody with an account', () => {
    const madeAt = new Date('2026-12-01T10:00:00Z')
    expect(isMadeBySession(madeAt, new Date('2026-12-01T10:00:02Z'))).toBe(true)
    expect(isMadeBySession(madeAt, new Date('2026-12-02T10:00:00Z'))).toBe(false)
    expect(isMadeBySession(null, madeAt)).toBe(false)
    expect(isMadeBySession(madeAt, undefined)).toBe(false)
  })
})
