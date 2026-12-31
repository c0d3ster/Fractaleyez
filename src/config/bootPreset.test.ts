import { afterEach, describe, expect, it, vi } from 'vitest'

import { hasPresetLink, loadBootPreset } from './bootPreset'
import { configDefaults } from './configDefaults'

type Routes = Record<string, unknown>

const preset = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'p1', name: 'fractalDive', pack: 'Reddit', packs: ['Reddit'], sprite: 'galaxySprite.png', isOwn: false, updatedAt: '2026-11-29T06:41:02.988Z',
  ...overrides,
})
const pack = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'k1', name: 'Reddit', slug: 'reddit', isPremium: false, isOwn: false, isEntitled: true,
  ...overrides,
})
const stored = { user: { speed: 2.5, sway: 220, cameraX: 220, cameraY: 220 }, logo: { size: 0.33, sprite: ['fractaleye.png'] }, auto: { effects: true } }

/** Answers each URL with its route's JSON; anything else is a 404. */
const serve = (routes: Routes): ReturnType<typeof vi.fn> => {
  const fetchMock = vi.fn(async (url: string) => {
    const body = routes[url]
    return body === undefined
      ? new Response('not found', { status: 404 })
      : new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const lists = (presets: unknown[], packs: unknown[]): Routes => ({ '/api/presets': presets, '/api/packs': packs })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('loadBootPreset', () => {
  it('is null with no link, without a request', async () => {
    const fetchMock = serve({})
    expect(hasPresetLink('')).toBe(false)
    await expect(loadBootPreset('')).resolves.toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('loads the linked preset config, merged over the defaults like a preset the UI loads', async () => {
    serve({ ...lists([preset()], [pack()]), '/api/preset?id=p1': { config: stored, updatedAt: '2026-11-29T06:41:02.988Z' } })
    expect(hasPresetLink('?preset=reddit/fractaldive')).toBe(true)
    const booted = await loadBootPreset('?preset=reddit/fractaldive')
    expect(booted?.id).toBe('p1')
    expect(booted?.start).toEqual({ camera: { x: 220, y: 220 }, bearing: 0, logoBearing: 0, shape: null })
    expect(booted?.config.user.sway.value).toBe(220)
    expect(booted?.config.logo.size.value).toBe(0.33)
    expect(booted?.config.auto.effects.value).toBe(true)
    // Anything the preset leaves out keeps its default.
    expect(booted?.config.user.rotationSpeed.value).toBe(configDefaults.user.rotationSpeed.value)
  })

  it('opens another user\'s preset, which no list has, by asking the server', async () => {
    const shared = preset({ id: 'p9', name: 'My Look', pack: 'Chill', packs: ['Chill'] })
    serve({ ...lists([preset()], [pack()]), '/api/presetLink?pack=chill&preset=my-look': shared, '/api/preset?id=p9': { config: stored, updatedAt: null } })
    const booted = await loadBootPreset('?preset=Chill/My Look')
    expect(booted?.id).toBe('p9')
    expect(booted?.config.user.sway.value).toBe(220)
  })

  it('leaves to the UI a preset only a signed-in viewer can open', async () => {
    serve({ ...lists([preset()], [pack({ isPremium: true, isEntitled: false })]), '/api/preset?id=p1': { config: stored, updatedAt: null } })
    await expect(loadBootPreset('?preset=reddit/fractaldive')).resolves.toBeNull()
  })

  it('leaves to the UI a preset with the viewer own image in it (@user)', async () => {
    const withUser = { ...stored, logo: { sprite: ['@user'] } }
    serve({ ...lists([preset()], [pack()]), '/api/preset?id=p1': { config: withUser, updatedAt: null } })
    await expect(loadBootPreset('?preset=reddit/fractaldive')).resolves.toBeNull()
  })

  it('is null for a link that names nothing, and fails (for startup to fall back) when the API does', async () => {
    serve(lists([preset()], [pack()]))
    await expect(loadBootPreset('?preset=reddit/missing')).resolves.toBeNull()
    serve({})
    await expect(loadBootPreset('?preset=reddit/fractaldive')).rejects.toThrow('/api/presets answered 404')
  })
})
