import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Types } from 'mongoose'
import { PresetMeta, PresetNameRow } from '../repositories/PresetRepository.js'
import { presetRepository } from '../repositories/PresetRepository.js'
import { packRepository, PackMeta } from '../repositories/PackRepository.js'
import { IPreset } from '../models/Preset.js'
import { IPack } from '../models/Pack.js'
import { defaultFirst, PresetService, toUpdatedAt } from './PresetService.js'
import { userRepository } from '../repositories/UserRepository.js'
import { IUser, PlanId } from '../models/User.js'
import { FREE_OPTIONS } from '../../src/config/freeOptions.config.js'

// The real EntitlementService runs against these, so the tests cover the quota rules end to end down to the counts.
vi.mock('../repositories/PresetRepository.js', async (importOriginal) => ({
  isTourSaveTakenError: (await importOriginal<typeof import('../repositories/PresetRepository.js')>()).isTourSaveTakenError,
  presetRepository: {
    create: vi.fn(), upsert: vi.fn(), findById: vi.fn(), countByUserId: vi.fn(), existsForUser: vi.fn(),
    existsBuiltIn: vi.fn(), createBuiltIn: vi.fn(), upsertBuiltIn: vi.fn(), findVisibleTo: vi.fn(), findAllNames: vi.fn(),
    findTourSave: vi.fn(),
  },
}))
vi.mock('../repositories/PackRepository.js', () => ({
  packRepository: { findVisibleTo: vi.fn(), countByUserId: vi.fn(), findByPresetId: vi.fn(), findByName: vi.fn(), findBySlug: vi.fn(), create: vi.fn(), addPreset: vi.fn() },
}))
vi.mock('../repositories/UploadRepository.js', () => ({
  uploadRepository: { countByUserId: vi.fn() },
}))
vi.mock('../repositories/UserRepository.js', () => ({
  userRepository: { findByClerkId: vi.fn() },
}))

beforeEach(() => {
  vi.mocked(presetRepository.findVisibleTo).mockReset().mockResolvedValue([])
  vi.mocked(presetRepository.findAllNames).mockReset().mockResolvedValue([])
  vi.mocked(presetRepository.findTourSave).mockReset().mockResolvedValue(null)
  vi.mocked(packRepository.findVisibleTo).mockReset().mockResolvedValue([])
})

const asUser = (plan: PlanId, isAdmin = false): void => {
  vi.mocked(userRepository.findByClerkId).mockResolvedValue({ clerkId: 'user_1', plan, isAdmin } as unknown as IUser)
}

const row = (name: string, userId?: string): PresetMeta => ({
  _id: new Types.ObjectId(),
  name,
  sprite: 'galaxySprite.png',
  userId,
})

const names = (rows: PresetMeta[]): string[] => rows.map((r) => r.name)

describe('defaultFirst', () => {
  it('moves the global default to the front and keeps the rest in their original order', () => {
    const rows = [row('pointerz'), row('circles'), row('default'), row('notes')]
    expect(names(defaultFirst(rows))).toEqual(['default', 'pointerz', 'circles', 'notes'])
  })

  it('leaves a list that already starts with the default unchanged', () => {
    const rows = [row('default'), row('pointerz')]
    expect(names(defaultFirst(rows))).toEqual(['default', 'pointerz'])
  })

  it('does not pin a user-owned preset that happens to be named default', () => {
    const rows = [row('pointerz'), row('default', 'user_1'), row('default')]
    const result = defaultFirst(rows)
    expect(result[0]).toBe(rows[2])
    expect(names(result)).toEqual(['default', 'pointerz', 'default'])
  })

  it('returns the list as-is when there is no default', () => {
    const rows = [row('pointerz'), row('circles')]
    expect(names(defaultFirst(rows))).toEqual(['pointerz', 'circles'])
  })
})

describe('updatedAt', () => {
  it('is an ISO string for a timestamped document and null for a legacy one', () => {
    expect(toUpdatedAt(new Date('2026-10-19T12:30:00.000Z'))).toBe('2026-10-19T12:30:00.000Z')
    expect(toUpdatedAt(undefined)).toBeNull()
  })

  it('is listed for every preset, so a client can tell which cached copies are out of date', async () => {
    const stamped = { ...row('pointerz'), updatedAt: new Date('2026-10-19T12:30:00.000Z') }
    vi.mocked(presetRepository.findVisibleTo).mockResolvedValue([row('default'), stamped])
    vi.mocked(packRepository.findVisibleTo).mockResolvedValue([])
    const list = await new PresetService().listPresetsForViewer(null)
    expect(list.map((p) => [p.name, p.updatedAt])).toEqual([['default', null], ['pointerz', '2026-10-19T12:30:00.000Z']])
  })
})

describe('outline', () => {
  it('lists each preset\'s outline, empty for one stored without a config', async () => {
    const stacked = { ...row('stack'), config: { fractal: { family: 2 }, layers: { order: ['fractal'] } } }
    vi.mocked(presetRepository.findVisibleTo).mockResolvedValue([stacked, row('bare')])
    vi.mocked(packRepository.findVisibleTo).mockResolvedValue([])
    const list = await new PresetService().listPresetsForViewer(null)
    expect(list.map((p) => p.outline)).toEqual([{ fractal: { family: 2 }, layers: { order: ['fractal'] } }, {}])
  })
})

describe('pack membership', () => {
  const pack = (name: string, presetIds: Types.ObjectId[]): PackMeta => ({ _id: new Types.ObjectId(), name, slug: name, userId: 'u', isPremium: false, presetIds })

  it('lists a preset under every pack that references it, and falls back to the legacy pack string', async () => {
    const shared = { ...row('@userSpin'), pack: '@user' }
    const legacy = { ...row('fire'), pack: 'Elemental' }
    vi.mocked(presetRepository.findVisibleTo).mockResolvedValue([shared, legacy])
    vi.mocked(packRepository.findVisibleTo).mockResolvedValue([pack('Essentials', [shared._id]), pack('@user', [shared._id])])
    const list = await new PresetService().listPresetsForViewer(null)
    expect(list.map((p) => [p.name, p.packs])).toEqual([['@userSpin', ['Essentials', '@user']], ['fire', ['Elemental']]])
  })
})

describe('what a viewer may see', () => {
  const service = new PresetService()
  const pack = (origin: PackMeta['origin'], presetIds: Types.ObjectId[] = []): PackMeta =>
    ({ _id: new Types.ObjectId(), name: 'P', slug: 'p', userId: 'admin', isPremium: false, origin, presetIds })
  it('asks the database for the presets of built-in packs only, not those of a creator pack', async () => {
    const listed = new Types.ObjectId()
    const legacy = new Types.ObjectId()
    vi.mocked(packRepository.findVisibleTo).mockResolvedValue([pack('builtIn', [listed]), pack(undefined, [legacy]), pack('creator', [new Types.ObjectId()])])
    await service.listPresetsForViewer('user_1')
    expect(packRepository.findVisibleTo).toHaveBeenCalledWith('user_1')
    expect(presetRepository.findVisibleTo).toHaveBeenCalledWith('user_1', [listed, legacy])
  })

})

describe('PresetService#savePreset @user gate', () => {
  const service = new PresetService()
  const saved = { _id: 'p1', name: 'x' } as unknown as IPreset
  const save = (sprites: unknown, force = false): Promise<IPreset> =>
    service.savePreset({ name: 'x', pack: '', config: { particle: { sprites } }, userId: 'user_1', force })

  beforeEach(() => {
    vi.mocked(presetRepository.create).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.upsert).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.countByUserId).mockReset().mockResolvedValue(0)
    vi.mocked(presetRepository.existsForUser).mockReset().mockResolvedValue(false)
    asUser('free')
  })

  it('rejects a non-admin saving a preset containing @user with a 403', async () => {
    await expect(save(['@user', 'a.png'])).rejects.toMatchObject({
      status: 403,
      message: 'Only admins can create presets that use @user',
    })
    expect(presetRepository.create).not.toHaveBeenCalled()
  })

  it('rejects @user in the older { value: [...] } shape too', async () => {
    await expect(save({ value: ['a.png', '@user'] })).rejects.toMatchObject({ status: 403 })
  })

  it('gates the force upsert path', async () => {
    await expect(save(['@user'], true)).rejects.toMatchObject({ status: 403 })
    expect(presetRepository.upsert).not.toHaveBeenCalled()
  })

  it('lets an admin save @user, on both paths', async () => {
    asUser('free', true)
    await expect(save(['@user', 'a.png'])).resolves.toBe(saved)
    await expect(save(['@user'], true)).resolves.toBe(saved)
    expect(userRepository.findByClerkId).toHaveBeenCalledWith('user_1')
  })

  describe('logo.sprite', () => {
    const saveLogo = (sprite: unknown, force = false): Promise<IPreset> =>
      service.savePreset({ name: 'x', pack: '', config: { particle: { sprites: ['a.png'] }, logo: { sprite } }, userId: 'user_1', force })

    it('rejects a non-admin saving @user in the logo list, on both paths', async () => {
      await expect(saveLogo(['@user'])).rejects.toMatchObject({ status: 403 })
      await expect(saveLogo(['@user'], true)).rejects.toMatchObject({ status: 403 })
      expect(presetRepository.create).not.toHaveBeenCalled()
      expect(presetRepository.upsert).not.toHaveBeenCalled()
    })

    it('rejects @user in the older { value: [...] } logo shape too', async () => {
      await expect(saveLogo({ value: ['@user'] })).rejects.toMatchObject({ status: 403 })
    })

    it('lets an admin save @user in the logo list', async () => {
      asUser('free', true)
      await expect(saveLogo(['@user'])).resolves.toBe(saved)
    })

    it('leaves a plain logo sprite alone', async () => {
      await expect(saveLogo(['logo.png'])).resolves.toBe(saved)
    })
  })

  it('leaves presets without @user alone', async () => {
    await expect(save(['a.png'])).resolves.toBe(saved)
    await expect(save(['a.png'], true)).resolves.toBe(saved)
  })
})

describe('PresetService#savePreset quota', () => {
  const service = new PresetService()
  const saved = { _id: 'p1', name: 'x' } as unknown as IPreset
  const save = (force = false): Promise<IPreset> =>
    service.savePreset({ name: 'x', pack: '', config: { particle: { sprites: ['a.png'] } }, userId: 'user_1', force })

  beforeEach(() => {
    vi.mocked(presetRepository.create).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.upsert).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.existsForUser).mockReset().mockResolvedValue(false)
    vi.mocked(presetRepository.countByUserId).mockReset()
    asUser('free')
  })

  it('lets a Dream user save up to the limit', async () => {
    vi.mocked(presetRepository.countByUserId).mockResolvedValue(2)
    await expect(save()).resolves.toBe(saved)
  })

  it('refuses a new preset at the limit, on both paths, with the quota details', async () => {
    vi.mocked(presetRepository.countByUserId).mockResolvedValue(3)
    const refused = { status: 403, quota: 'savedPresets', limit: 3, plan: 'free' }
    await expect(save()).rejects.toMatchObject(refused)
    await expect(save(true)).rejects.toMatchObject(refused)
    expect(presetRepository.create).not.toHaveBeenCalled()
    expect(presetRepository.upsert).not.toHaveBeenCalled()
  })

  it('always lets an existing preset be overwritten, even over the limit after a downgrade', async () => {
    vi.mocked(presetRepository.countByUserId).mockResolvedValue(9)
    vi.mocked(presetRepository.findVisibleTo).mockResolvedValue([row('x', 'user_1')])
    await expect(save(true)).resolves.toBe(saved)
    expect(presetRepository.countByUserId).not.toHaveBeenCalled()
  })

  it('raises the limit for Lucid and lifts it for Third Eye and admins', async () => {
    vi.mocked(presetRepository.countByUserId).mockResolvedValue(14)
    asUser('tier1')
    await expect(save()).resolves.toBe(saved)
    vi.mocked(presetRepository.countByUserId).mockResolvedValue(15)
    await expect(save()).rejects.toMatchObject({ quota: 'savedPresets', limit: 15, plan: 'tier1' })
    asUser('tier2')
    await expect(save()).resolves.toBe(saved)
    asUser('free', true)
    await expect(save()).resolves.toBe(saved)
  })

  it('treats a user with no document as Dream', async () => {
    vi.mocked(userRepository.findByClerkId).mockResolvedValue(null)
    vi.mocked(presetRepository.countByUserId).mockResolvedValue(3)
    await expect(save()).rejects.toMatchObject({ limit: 3, plan: 'free' })
  })
})

describe('PresetService#savePreset premium preview', () => {
  const service = new PresetService()
  const saved = { _id: 'p1', name: 'x' } as unknown as IPreset
  const sourceId = new Types.ObjectId()
  const save = (force = false): Promise<IPreset> =>
    service.savePreset({ name: 'x', pack: '', config: { particle: { sprites: ['a.png'] } }, userId: 'user_1', force, sourcePresetId: String(sourceId) })
  const source = (fields: Partial<IPreset> = {}): void => {
    vi.mocked(presetRepository.findById).mockResolvedValue({ _id: sourceId, name: 'aurora', pack: '', ...fields } as unknown as IPreset)
  }
  const pack = (fields: Partial<PackMeta> = {}): PackMeta =>
    ({ _id: new Types.ObjectId(), name: 'Cosmic', slug: 'cosmic', userId: 'owner', isPremium: true, presetIds: [sourceId], ...fields })
  const inPacks = (...packs: PackMeta[]): void => {
    vi.mocked(packRepository.findByPresetId).mockResolvedValue(packs)
  }
  const refused = { status: 403, code: 'premium_preview' }

  beforeEach(() => {
    vi.mocked(presetRepository.create).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.upsert).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.existsForUser).mockReset().mockResolvedValue(false)
    vi.mocked(presetRepository.countByUserId).mockReset().mockResolvedValue(0)
    vi.mocked(packRepository.findByName).mockReset().mockResolvedValue([])
    vi.mocked(packRepository.findByPresetId).mockReset().mockResolvedValue([])
    vi.mocked(presetRepository.findById).mockReset()
    source()
    asUser('free')
  })

  it('refuses a Dream user saving from a preset that is only in premium packs, on both paths', async () => {
    inPacks(pack(), pack({ name: 'Nebula' }))
    await expect(save()).rejects.toMatchObject(refused)
    await expect(save(true)).rejects.toMatchObject(refused)
    expect(presetRepository.create).not.toHaveBeenCalled()
    expect(presetRepository.upsert).not.toHaveBeenCalled()
  })

  it('allows the save when any pack the preset is in is free', async () => {
    inPacks(pack(), pack({ name: 'Essentials', isPremium: false }))
    await expect(save()).resolves.toBe(saved)
  })

  it('allows plans that include the pack: Lucid for built-in packs, Third Eye for creator packs too, and admins', async () => {
    inPacks(pack())
    asUser('tier1')
    await expect(save()).resolves.toBe(saved)
    inPacks(pack({ origin: 'creator' }))
    await expect(save()).rejects.toMatchObject(refused)
    asUser('tier2')
    await expect(save()).resolves.toBe(saved)
    asUser('free', true)
    await expect(save()).resolves.toBe(saved)
  })

  it('allows the owner of the premium pack', async () => {
    inPacks(pack({ userId: 'user_1' }))
    await expect(save()).resolves.toBe(saved)
  })

  it('falls back to the legacy pack name when no pack lists the preset', async () => {
    source({ pack: 'Cosmic' })
    vi.mocked(packRepository.findByName).mockResolvedValue([pack({ presetIds: [] })])
    await expect(save()).rejects.toMatchObject(refused)
    expect(packRepository.findByName).toHaveBeenCalledWith('Cosmic')
  })

  it('allows a source in no pack, the user\'s own preset, and one that no longer exists', async () => {
    await expect(save()).resolves.toBe(saved)
    inPacks(pack())
    source({ userId: 'user_1' })
    await expect(save()).resolves.toBe(saved)
    vi.mocked(presetRepository.findById).mockResolvedValue(null)
    await expect(save()).resolves.toBe(saved)
  })

  it('skips the check when no source is sent', async () => {
    inPacks(pack())
    await expect(service.savePreset({ name: 'x', pack: '', config: {}, userId: 'user_1', force: false })).resolves.toBe(saved)
    expect(presetRepository.findById).not.toHaveBeenCalled()
  })
})

describe('PresetService#savePreset Lucid options', () => {
  const service = new PresetService()
  const saved = { _id: 'p1', name: 'x' } as unknown as IPreset
  const HOPALONG = { orbit: { kind: 0 } }
  const GOLDEN = { orbit: { kind: 1 } }
  const save = (config: Record<string, unknown>, force = false): Promise<IPreset> =>
    service.savePreset({ name: 'x', pack: '', config, userId: 'user_1', force })
  const refused = { status: 403, code: 'premium_option' }
  const freeOrbitTypes = FREE_OPTIONS.orbitType

  beforeEach(() => {
    vi.mocked(presetRepository.create).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.upsert).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.countByUserId).mockReset().mockResolvedValue(0)
    asUser('free')
  })

  afterEach(() => {
    FREE_OPTIONS.orbitType = freeOrbitTypes
  })

  it('refuses a Dream save with Golden, and takes the same one with Hopalong', async () => {
    await expect(save(GOLDEN)).rejects.toMatchObject(refused)
    expect(presetRepository.create).not.toHaveBeenCalled()
    await expect(save(HOPALONG)).resolves.toBe(saved)
  })

  it('refuses a Dream save with the logo on Spiral, and takes Ring', async () => {
    await expect(save({ logo: { type: 'spiral' } })).rejects.toMatchObject(refused)
    await expect(save({ logo: { type: 'ring' } })).resolves.toBe(saved)
  })

  it('refuses a Dream save with a hand-picked fractal shape, and takes it from Lucid', async () => {
    const picked = { fractal: { family: 0, tour: 50, shapeRe: -0.7, shapeIm: 0.2 } }
    await expect(save(picked)).rejects.toMatchObject(refused)
    expect(presetRepository.create).not.toHaveBeenCalled()
    await expect(save({ ...picked, layers: { meta: { fractal: { enabled: false } } } })).resolves.toBe(saved)
    asUser('tier1')
    await expect(save(picked)).resolves.toBe(saved)
  })

  describe('the people effects', () => {
    const withPeople = (people: Record<string, unknown>): Record<string, unknown> => ({ video: { clips: ['dancer.mp4'] }, people })

    it.each([
      ['a trail', withPeople({ trail: 'smear' }), 'a trail effect'],
      ['Contours', withPeople({ contours: true }), 'an outline effect'],
      ['Tunnel', withPeople({ tunnel: true }), 'a follow effect'],
      ['Contours around the logo', { logo: { type: 'single', contours: true } }, 'a logo outline effect'],
      ['two outline effects', withPeople({ contours: true, disperse: true, glow: true }), 'outline effects'],
    ])('refuses a Dream save with %s and says what to do, and takes it from Lucid', async (_, config, words) => {
      await expect(save(config)).rejects.toMatchObject({ ...refused, message: expect.stringContaining(`This look uses ${words} your plan`) })
      expect(presetRepository.create).not.toHaveBeenCalled()
      asUser('tier1')
      await expect(save(config)).resolves.toBe(saved)
    })

    it('takes Color, Glow and Third eye from Dream, and Glow around the logo', async () => {
      await expect(save({ ...withPeople({ trail: 'color', glow: true, thirdEye: true }), logo: { type: 'single', glow: true } })).resolves.toBe(saved)
    })

    it('does not count those of a Video layer that is off or not in the stack', async () => {
      const people = { trail: 'echoes', contours: true }
      await expect(save({ ...withPeople(people), layers: { meta: { video: { enabled: false } } } })).resolves.toBe(saved)
      await expect(save({ people })).resolves.toBe(saved)
    })
  })

  it('refuses an option missing from the list', async () => {
    await expect(save({ orbit: { kind: 99 } })).rejects.toMatchObject(refused)
    await expect(save({ logo: { type: 'brandNew' } })).rejects.toMatchObject(refused)
  })

  it('takes Golden from Lucid, Third Eye and admins', async () => {
    asUser('tier1')
    await expect(save(GOLDEN)).resolves.toBe(saved)
    asUser('tier2')
    await expect(save(GOLDEN)).resolves.toBe(saved)
    asUser('free', true)
    await expect(save(GOLDEN)).resolves.toBe(saved)
  })

  it('takes Golden from Dream once it is on the free list', async () => {
    FREE_OPTIONS.orbitType = [...freeOrbitTypes, 1]
    await expect(save(GOLDEN)).resolves.toBe(saved)
  })

  describe('over an own preset', () => {
    /** The account's preset `x`, as it is stored. */
    const hasPreset = (config: Record<string, unknown>): void => {
      const own = row('x', 'user_1')
      vi.mocked(presetRepository.findVisibleTo).mockResolvedValue([own])
      vi.mocked(presetRepository.findById).mockReset().mockImplementation(async (id) => (id === String(own._id) ? { ...own, config } as unknown as IPreset : null))
    }

    it('keeps the ones it already uses, with the rest of the look changed', async () => {
      hasPreset({ logo: { type: 'tree' }, orbit: { kind: 1 }, fractal: { shapeRe: -0.7, shapeIm: 0.2 } })
      await expect(save({ logo: { type: 'tree', size: 2 }, orbit: { kind: 1, a: 3 }, fractal: { shapeRe: -0.7, shapeIm: 0.2, tour: 10 } }, true)).resolves.toBe(saved)
      await expect(save({ logo: { type: 'tree' } }, true)).resolves.toBe(saved)
    })

    it('refuses one it does not use, also another of the same kind', async () => {
      hasPreset({ logo: { type: 'tree' } })
      await expect(save({ logo: { type: 'spiral' } }, true)).rejects.toMatchObject(refused)
      await expect(save({ logo: { type: 'tree' }, ...GOLDEN }, true)).rejects.toMatchObject(refused)
      await expect(save({ logo: { type: 'tree' }, fractal: { shapeRe: -0.7, shapeIm: 0.2 } }, true)).rejects.toMatchObject(refused)
      expect(presetRepository.upsert).not.toHaveBeenCalled()
    })

    it('goes by each people effect, not by its group', async () => {
      const look = (on: Record<string, unknown>): Record<string, unknown> => ({ video: { clips: ['dancer.mp4'] }, people: on })
      hasPreset(look({ contours: true, tunnel: true }))
      await expect(save(look({ contours: true, tunnel: true, glow: true, reach: 40 }), true)).resolves.toBe(saved)
      await expect(save(look({ contours: true }), true)).resolves.toBe(saved)
      await expect(save(look({ contours: true, shockwave: true }), true)).rejects.toMatchObject(refused)
      // Around the logo it is another effect.
      await expect(save({ ...look({ contours: true }), logo: { contours: true } }, true)).rejects.toMatchObject(refused)
    })

    it('does not count one on a layer that is off as used', async () => {
      hasPreset({ ...GOLDEN, layers: { meta: { orbit: { enabled: false } } } })
      await expect(save(GOLDEN, true)).rejects.toMatchObject(refused)
    })

    it('still asks before it overwrites', async () => {
      hasPreset(GOLDEN)
      await expect(save(GOLDEN)).rejects.toMatchObject({ status: 409 })
    })
  })
})

describe('PresetService#savePreset tour save', () => {
  const service = new PresetService()
  const saved = { _id: 'p1', name: 'x' } as unknown as IPreset
  const GOLDEN = { orbit: { kind: 1 } }
  const SPIRAL = { logo: { type: 'spiral' } }
  type Options = { name?: string; force?: boolean; tourSave?: boolean; sourcePresetId?: string }
  const save = (config: Record<string, unknown>, { name = 'x', force = false, tourSave = true, sourcePresetId }: Options = {}): Promise<IPreset> =>
    service.savePreset({ name, pack: '', config, userId: 'user_1', force, tourSave, sourcePresetId })
  const refused = { status: 403, code: 'premium_option' }
  /** The account's tour preset, under the name `x`. */
  const hasTourPreset = (config: Record<string, unknown>): IPreset => {
    const own = row('x', 'user_1')
    const other = row('other', 'user_1')
    const preset = { ...own, config, tourSave: true } as unknown as IPreset
    vi.mocked(presetRepository.findVisibleTo).mockResolvedValue([own, other])
    vi.mocked(presetRepository.findTourSave).mockResolvedValue(preset)
    vi.mocked(presetRepository.findById).mockImplementation(async (id) => (id === String(other._id) ? { ...other, config: {} } as unknown as IPreset : preset))
    return preset
  }

  beforeEach(() => {
    vi.mocked(presetRepository.create).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.upsert).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.countByUserId).mockReset().mockResolvedValue(0)
    vi.mocked(presetRepository.findById).mockReset().mockResolvedValue(null)
    asUser('free')
  })

  it('takes a Lucid option from Dream and flags the preset', async () => {
    const people = { video: { clips: ['dancer.mp4'] }, people: { trail: 'smear', contours: true, disperse: true, lean: true } }
    await expect(save({ ...GOLDEN, ...SPIRAL, ...people, fractal: { shapeRe: -0.7, shapeIm: 0.2 } })).resolves.toBe(saved)
    expect(presetRepository.create).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user_1', tourSave: true }))
  })

  it('flags no other save', async () => {
    await save({}, { tourSave: false })
    expect(vi.mocked(presetRepository.create).mock.lastCall?.[0]).not.toHaveProperty('tourSave')
    expect(presetRepository.findTourSave).not.toHaveBeenCalled()
  })

  it('refuses a second one with a Lucid option, and saves one without as any other preset', async () => {
    hasTourPreset(GOLDEN)
    await expect(save(GOLDEN, { name: 'y' })).rejects.toMatchObject(refused)
    expect(presetRepository.create).not.toHaveBeenCalled()
    await expect(save({ orbit: { kind: 0 } }, { name: 'y' })).resolves.toBe(saved)
    expect(vi.mocked(presetRepository.create).mock.lastCall?.[0]).not.toHaveProperty('tourSave')
  })

  it('goes by the plan when another tour save lands at the same moment', async () => {
    const taken = Object.assign(new Error('E11000'), { code: 11000, keyPattern: { userId: 1 } })
    vi.mocked(presetRepository.create).mockRejectedValueOnce(taken)
    vi.mocked(presetRepository.findTourSave).mockResolvedValueOnce(null).mockResolvedValue({ _id: 'p0', config: GOLDEN } as unknown as IPreset)
    await expect(save(GOLDEN)).rejects.toMatchObject(refused)
    expect(presetRepository.create).toHaveBeenCalledTimes(1)
  })

  it('answers the same save sent twice with the preset it made', async () => {
    const preset = hasTourPreset(GOLDEN)
    await expect(save({ orbit: { kind: 1 } })).resolves.toBe(preset)
    expect(presetRepository.create).not.toHaveBeenCalled()
    await expect(save({ orbit: { kind: 1, a: 2 } })).rejects.toMatchObject({ status: 409 })
  })

  it('answers the same save sent twice at once with the preset it made', async () => {
    const own = row('x', 'user_1')
    // The second one looked before the first had written, then finds the name taken.
    vi.mocked(presetRepository.findVisibleTo).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValue([own])
    vi.mocked(presetRepository.create).mockRejectedValueOnce(Object.assign(new Error('E11000'), { code: 11000, keyPattern: { name: 1, userId: 1 } }))
    const preset = { ...own, config: GOLDEN } as unknown as IPreset
    vi.mocked(presetRepository.findById).mockResolvedValue(preset)
    await expect(save(GOLDEN)).resolves.toBe(preset)
    expect(presetRepository.create).toHaveBeenCalledTimes(1)
  })

  it('lets the tour preset be overwritten while it adds no Lucid option', async () => {
    hasTourPreset(GOLDEN)
    const overwrite = { force: true, tourSave: false }
    await expect(save({ orbit: { kind: 1, a: 2 } }, overwrite)).resolves.toBe(saved)
    await expect(save({ orbit: { kind: 0 } }, overwrite)).resolves.toBe(saved)
    await expect(save({ ...GOLDEN, ...SPIRAL }, overwrite)).rejects.toMatchObject(refused)
    await expect(save({ orbit: { kind: 99 } }, overwrite)).rejects.toMatchObject(refused)
    await expect(save(GOLDEN, { ...overwrite, name: 'other' })).rejects.toMatchObject(refused)
  })

  it('still refuses a copy of a premium pack preset', async () => {
    const sourceId = new Types.ObjectId()
    vi.mocked(presetRepository.findById).mockResolvedValue({ _id: sourceId, name: 'aurora', pack: '' } as unknown as IPreset)
    vi.mocked(packRepository.findByPresetId).mockResolvedValue([{ _id: new Types.ObjectId(), name: 'Cosmic', slug: 'cosmic', userId: 'owner', isPremium: true, presetIds: [sourceId] }])
    await expect(save(GOLDEN, { sourcePresetId: String(sourceId) })).rejects.toMatchObject({ status: 403, code: 'premium_preview' })
    expect(presetRepository.create).not.toHaveBeenCalled()
  })

  it('counts toward the quota', async () => {
    vi.mocked(presetRepository.countByUserId).mockResolvedValue(3)
    await expect(save(GOLDEN)).rejects.toMatchObject({ status: 403, quota: 'savedPresets', limit: 3 })
  })
})

describe('PresetService#savePreset pack', () => {
  const service = new PresetService()
  const saved = { _id: new Types.ObjectId(), name: 'x' } as unknown as IPreset
  const save = (pack: string): Promise<IPreset> =>
    service.savePreset({ name: 'x', pack, config: { particle: { sprites: ['a.png'] } }, userId: 'user_1', force: false })
  const existing = (userId: string, origin?: PackMeta['origin']): IPack => ({ _id: new Types.ObjectId(), name: 'Reddit', slug: 'reddit', userId, origin }) as unknown as IPack

  beforeEach(() => {
    vi.mocked(presetRepository.create).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.createBuiltIn).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.existsBuiltIn).mockReset().mockResolvedValue(false)
    vi.mocked(presetRepository.existsForUser).mockReset().mockResolvedValue(false)
    vi.mocked(presetRepository.countByUserId).mockReset().mockResolvedValue(0)
    vi.mocked(packRepository.countByUserId).mockReset().mockResolvedValue(0)
    vi.mocked(packRepository.findBySlug).mockReset().mockResolvedValue(null)
    vi.mocked(packRepository.create).mockReset().mockImplementation(async (data) => ({ _id: new Types.ObjectId(), ...data }) as unknown as IPack)
    vi.mocked(packRepository.addPreset).mockReset()
    asUser('free')
  })

  it('creates the named pack when none exists and adds the preset to it', async () => {
    await expect(save('Reddit')).resolves.toBe(saved)
    expect(packRepository.findBySlug).toHaveBeenCalledWith('reddit')
    expect(packRepository.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Reddit', slug: 'reddit', userId: 'user_1', origin: 'creator' }))
    const created = await vi.mocked(packRepository.create).mock.results[0]?.value
    expect(packRepository.addPreset).toHaveBeenCalledWith(created._id, saved._id)
  })

  it('makes an admin-created pack built-in, and the preset in it a built-in one', async () => {
    asUser('free', true)
    await save('Reddit')
    expect(packRepository.create).toHaveBeenCalledWith(expect.objectContaining({ origin: 'builtIn' }))
    expect(presetRepository.createBuiltIn).toHaveBeenCalled()
    expect(presetRepository.create).not.toHaveBeenCalled()
  })

  it('adds the preset to an existing pack of the user, matched by slug', async () => {
    const pack = existing('user_1')
    vi.mocked(packRepository.findBySlug).mockResolvedValue(pack)
    await save('reddit!')
    expect(packRepository.create).not.toHaveBeenCalled()
    expect(packRepository.addPreset).toHaveBeenCalledWith(pack._id, saved._id)
  })

  it("refuses another user's pack name, which the saver can't see, before writing anything", async () => {
    for (const isAdmin of [false, true]) {
      asUser('free', isAdmin)
      vi.mocked(packRepository.findBySlug).mockResolvedValue(existing('someone_else', 'creator'))
      await expect(save('Reddit')).rejects.toMatchObject({ status: 422, message: 'That pack name is taken' })
    }
    expect(presetRepository.create).not.toHaveBeenCalled()
    expect(packRepository.addPreset).not.toHaveBeenCalled()
  })

  it('refuses the save before writing anything when a new pack would go over the pack quota', async () => {
    vi.mocked(packRepository.countByUserId).mockResolvedValue(1)
    await expect(save('Reddit')).rejects.toMatchObject({ status: 403, quota: 'privatePacks', limit: 1 })
    expect(presetRepository.create).not.toHaveBeenCalled()
    expect(packRepository.create).not.toHaveBeenCalled()
  })

  it('does nothing with packs when no pack is named', async () => {
    await save('')
    await save('!!!')
    expect(packRepository.findBySlug).not.toHaveBeenCalled()
    expect(packRepository.create).not.toHaveBeenCalled()
    expect(packRepository.addPreset).not.toHaveBeenCalled()
  })
})

describe('PresetService#savePreset built-in presets (admin)', () => {
  const service = new PresetService()
  const saved = { _id: new Types.ObjectId(), name: 'fractalDive' } as unknown as IPreset
  const config = { particle: { sprites: ['a.png'] } }
  const save = (pack: string, force = false): Promise<IPreset> =>
    service.savePreset({ name: 'fractalDive', pack, config, userId: 'user_1', force })
  const pack = (origin?: 'builtIn' | 'creator', userId = 'owner'): IPack =>
    ({ _id: new Types.ObjectId(), name: 'Reddit', slug: 'reddit', userId, origin }) as unknown as IPack

  beforeEach(() => {
    vi.mocked(presetRepository.create).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.upsert).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.createBuiltIn).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.upsertBuiltIn).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.existsBuiltIn).mockReset().mockResolvedValue(false)
    vi.mocked(presetRepository.existsForUser).mockReset().mockResolvedValue(false)
    vi.mocked(presetRepository.countByUserId).mockReset().mockResolvedValue(0)
    vi.mocked(packRepository.countByUserId).mockReset().mockResolvedValue(0)
    vi.mocked(packRepository.findBySlug).mockReset().mockResolvedValue(pack('builtIn'))
    vi.mocked(packRepository.addPreset).mockReset()
    asUser('free', true)
  })

  it('writes an admin save into a built-in pack as a built-in preset, with no owner', async () => {
    await expect(save('Reddit')).resolves.toBe(saved)
    const written = vi.mocked(presetRepository.createBuiltIn).mock.calls[0]?.[0]
    expect(written).toMatchObject({ name: 'fractalDive', pack: 'Reddit', config })
    expect(written).not.toHaveProperty('userId')
    expect(presetRepository.create).not.toHaveBeenCalled()
  })

  it('reads a pack stored before `origin` existed as built-in', async () => {
    vi.mocked(packRepository.findBySlug).mockResolvedValue(pack(undefined))
    await save('Reddit')
    expect(presetRepository.createBuiltIn).toHaveBeenCalled()
  })

  it('asks before overwriting a built-in preset, then overwrites it in place', async () => {
    vi.mocked(presetRepository.createBuiltIn).mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }))
    await expect(save('Reddit')).rejects.toMatchObject({ status: 409, presetName: 'fractalDive' })
    await expect(save('Reddit', true)).resolves.toBe(saved)
    expect(presetRepository.upsertBuiltIn).toHaveBeenCalledWith(expect.objectContaining({ name: 'fractalDive', pack: 'Reddit' }))
    expect(presetRepository.upsert).not.toHaveBeenCalled()
  })

  it('overwrites a built-in preset by name even with no pack named', async () => {
    vi.mocked(presetRepository.existsBuiltIn).mockResolvedValue(true)
    await save('', true)
    expect(presetRepository.existsBuiltIn).toHaveBeenCalledWith('fractalDive')
    expect(presetRepository.upsertBuiltIn).toHaveBeenCalled()
  })

  it("keeps an admin's own preset in their own creator pack, or with no pack and a new name", async () => {
    vi.mocked(packRepository.findBySlug).mockResolvedValue(pack('creator', 'user_1'))
    await save('Reddit')
    await save('')
    expect(presetRepository.create).toHaveBeenCalledTimes(2)
    expect(presetRepository.createBuiltIn).not.toHaveBeenCalled()
  })

  it('never makes a built-in preset for anyone else, whatever the pack or name', async () => {
    asUser('tier2')
    vi.mocked(presetRepository.existsBuiltIn).mockResolvedValue(true)
    await save('Reddit', true)
    expect(presetRepository.upsert).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user_1' }))
    expect(presetRepository.existsBuiltIn).not.toHaveBeenCalled()
    expect(presetRepository.upsertBuiltIn).not.toHaveBeenCalled()
    expect(presetRepository.createBuiltIn).not.toHaveBeenCalled()
  })
})

describe('PresetService#savePreset name normalization and conflicts', () => {
  const service = new PresetService()
  const saved = { _id: new Types.ObjectId(), name: 'x' } as unknown as IPreset
  const conflict = { status: 422, code: 'name_conflict' }
  const save = (name: string, { force = false, pack = '' } = {}): Promise<IPreset> =>
    service.savePreset({ name, pack, config: { particle: { sprites: ['a.png'] } }, userId: 'user_1', force })
  const visible = (...rows: PresetNameRow[]): void => {
    vi.mocked(presetRepository.findVisibleTo).mockResolvedValue(rows.map(({ name, userId }) => row(name, userId)))
  }
  const expectNothingWritten = (): void => {
    for (const write of [presetRepository.create, presetRepository.upsert, presetRepository.createBuiltIn, presetRepository.upsertBuiltIn, packRepository.create, packRepository.addPreset]) {
      expect(write).not.toHaveBeenCalled()
    }
  }

  beforeEach(() => {
    vi.mocked(presetRepository.create).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.upsert).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.createBuiltIn).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.upsertBuiltIn).mockReset().mockResolvedValue(saved)
    vi.mocked(presetRepository.existsForUser).mockReset().mockResolvedValue(false)
    vi.mocked(presetRepository.existsBuiltIn).mockReset().mockResolvedValue(false)
    vi.mocked(presetRepository.countByUserId).mockReset().mockResolvedValue(0)
    vi.mocked(packRepository.countByUserId).mockReset().mockResolvedValue(0)
    vi.mocked(packRepository.findBySlug).mockReset().mockResolvedValue(null)
    vi.mocked(packRepository.create).mockReset()
    vi.mocked(packRepository.addPreset).mockReset()
    asUser('free')
  })

  it('saves the normalized name, and looks up an existing one by it', async () => {
    await save(' My   Preset ')
    expect(presetRepository.findVisibleTo).toHaveBeenCalledWith('user_1')
    expect(presetRepository.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'My Preset' }))
  })

  it('refuses a name that reads the same as a built-in or own one, with or without force, and writes nothing', async () => {
    for (const userId of [undefined, 'user_1']) {
      visible({ name: 'My Preset', userId })
      await expect(save('myPreset', { pack: 'New Pack' })).rejects.toMatchObject(conflict)
      await expect(save('myPreset', { pack: 'New Pack', force: true })).rejects.toMatchObject(conflict)
    }
    expect(presetRepository.findVisibleTo).toHaveBeenCalledWith('user_1')
    expectNothingWritten()
  })

  it('refuses the literal name of a built-in preset when the user has no preset of that name', async () => {
    visible({ name: 'fractalDive' })
    await expect(save('fractalDive')).rejects.toMatchObject(conflict)
    await expect(save('fractalDive', { force: true })).rejects.toMatchObject(conflict)
    expectNothingWritten()
  })

  it('overwrites an own preset whose label also matches a built-in or another own one, with force', async () => {
    visible({ name: 'fractalDive' }, { name: 'Fractal Dive', userId: 'user_1' }, { name: 'fractal Dive', userId: 'user_1' })
    await expect(save('Fractal Dive', { force: true })).resolves.toBe(saved)
    expect(presetRepository.upsert).toHaveBeenCalledWith(expect.objectContaining({ name: 'Fractal Dive', userId: 'user_1' }))
    await expect(save('Fractal Dive')).rejects.toMatchObject({ status: 409 })
  })

  it('matches an own preset stored with inner whitespace by its normalized name: no quota, overwritten in place', async () => {
    vi.mocked(presetRepository.countByUserId).mockResolvedValue(3)
    visible({ name: 'My  Preset', userId: 'user_1' })
    await expect(save('My Preset', { force: true })).resolves.toBe(saved)
    expect(presetRepository.countByUserId).not.toHaveBeenCalled()
    expect(presetRepository.upsert).toHaveBeenCalledWith(expect.objectContaining({ name: 'My Preset' }), 'My  Preset')
    await expect(save('My Preset')).rejects.toMatchObject({ status: 409, presetName: 'My Preset' })
  })

  it("lists presets kept after their owner's account was deleted as visible", async () => {
    visible({ name: 'Kept Look', userId: 'deleted-user' })
    await expect(save('keptLook')).rejects.toMatchObject(conflict)
  })

  it('still asks before overwriting an own preset of the same name, then overwrites it', async () => {
    visible({ name: 'My Preset', userId: 'user_1' })
    vi.mocked(presetRepository.create).mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }))
    await expect(save('My  Preset')).rejects.toMatchObject({ status: 409, presetName: 'My Preset' })
    await expect(save('My Preset', { force: true })).resolves.toBe(saved)
  })

  it('lets an admin overwrite a built-in preset by its name, but not make another that reads the same', async () => {
    asUser('free', true)
    visible({ name: 'fractalDive' })
    vi.mocked(presetRepository.findAllNames).mockResolvedValue([{ name: 'fractalDive' }])
    vi.mocked(presetRepository.existsBuiltIn).mockImplementation(async (name) => name === 'fractalDive')
    await expect(save('Fractal Dive', { force: true })).rejects.toMatchObject(conflict)
    expectNothingWritten()
    await expect(save('fractalDive', { force: true })).resolves.toBe(saved)
    expect(presetRepository.upsertBuiltIn).toHaveBeenCalled()
  })

  it('lets an admin overwrite a built-in preset stored with an inner whitespace run, renaming it', async () => {
    asUser('free', true)
    vi.mocked(presetRepository.findAllNames).mockResolvedValue([{ name: 'Fractal  Dive' }])
    vi.mocked(presetRepository.existsBuiltIn).mockResolvedValue(false)
    await expect(save('Fractal  Dive', { force: true })).resolves.toBe(saved)
    expect(presetRepository.upsertBuiltIn).toHaveBeenCalledWith(expect.objectContaining({ name: 'Fractal Dive' }), 'Fractal  Dive')
  })

  it('asks before overwriting a legacy whitespace built-in row, and never adds a second one without force', async () => {
    asUser('free', true)
    vi.mocked(presetRepository.findAllNames).mockResolvedValue([{ name: 'Fractal  Dive' }])
    vi.mocked(presetRepository.existsBuiltIn).mockResolvedValue(false)
    await expect(save('Fractal Dive')).rejects.toMatchObject({ status: 409, presetName: 'Fractal Dive' })
    expect(presetRepository.createBuiltIn).not.toHaveBeenCalled()
    expect(presetRepository.upsertBuiltIn).not.toHaveBeenCalled()
  })

  it("does not let an admin's own same-name preset stand in for a built-in one", async () => {
    asUser('free', true)
    visible({ name: 'Aurora', userId: 'user_1' })
    vi.mocked(presetRepository.findAllNames).mockResolvedValue([{ name: 'Aurora', userId: 'user_1' }])
    await expect(save('Aurora', { pack: 'New Pack', force: true })).rejects.toMatchObject(conflict)
    expectNothingWritten()
  })

  it("lets an admin overwrite a built-in preset even when a user's own preset has the same name, asking first without force", async () => {
    asUser('free', true)
    vi.mocked(presetRepository.findAllNames).mockResolvedValue([{ name: 'Aurora' }, { name: 'Aurora', userId: 'user_2' }])
    vi.mocked(presetRepository.existsBuiltIn).mockResolvedValue(true)
    await expect(save('Aurora', { force: true })).resolves.toBe(saved)
    expect(presetRepository.upsertBuiltIn).toHaveBeenCalled()
    vi.mocked(presetRepository.createBuiltIn).mockRejectedValue(Object.assign(new Error('dup'), { code: 11000 }))
    await expect(save('Aurora')).rejects.toMatchObject({ status: 409, presetName: 'Aurora' })
  })

  it("refuses an admin's built-in preset that reads like a preset only another user can see", async () => {
    asUser('free', true)
    vi.mocked(presetRepository.findAllNames).mockResolvedValue([{ name: 'Their Look', userId: 'user_2' }])
    await expect(save('theirLook', { pack: 'New Pack', force: true })).rejects.toMatchObject(conflict)
    expectNothingWritten()
  })

  it('does not say which preset the name clashed with', async () => {
    visible({ name: 'My Preset', userId: 'user_1' })
    const err = await save('myPreset').catch((e: unknown) => e)
    expect(JSON.stringify(err)).not.toContain('My Preset')
  })
})
