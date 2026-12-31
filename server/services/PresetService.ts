import { isDeepStrictEqual } from 'util'
import { packRepository, PackMeta } from '../repositories/PackRepository.js'
import { isTourSaveTakenError, presetRepository, PresetMeta, UpsertData, BuiltInPresetData } from '../repositories/PresetRepository.js'
import { IPreset } from '../models/Preset.js'
import { entitlementService, PremiumPreviewError, Viewer } from './EntitlementService.js'
import { canUsePack } from './entitlements.js'
import { lockedOptionsIn } from '../../src/config/freeOptions.config.js'
import { isNameConflictError, NameConflictError } from './NameConflictError.js'
import { packService, toSlug } from './PackService.js'
import { isBuiltInPack } from './visibility.js'
import { normalizePresetName, toLabel } from '../../src/utils/presetLabel.js'

// Mirrors USER_REFERENCE in src/utils/userReference.ts.
const USER_REFERENCE = '@user'

type SavePresetParams = {
  name: string
  pack: string
  config: Record<string, unknown>
  userId: string
  force: boolean
  /** The preset the saved config was loaded from, if any: a premium one the user can only preview refuses the save. */
  sourcePresetId?: string
  /** The save at the end of the tour, which may use a Lucid option on any plan, once per account. After that it is a save like any other. */
  tourSave?: boolean
}

type ServiceError = Error & { status?: number; presetName?: string }

const serviceError = (message: string, status: number, presetName?: string): ServiceError => {
  const err = new Error(message) as ServiceError
  err.status = status
  if (presetName) err.presetName = presetName
  return err
}

const isNameTakenError = (e: unknown): boolean =>
  isNameConflictError(e) || (typeof e === 'object' && e !== null && 'status' in e && e.status === 409)

const isDuplicateKeyError = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && 'code' in e && (e as { code: number }).code === 11000

export type PublicPresetMeta = {
  id: string
  name: string
  pack: string  // always a string; empty when no pack assigned
  packs: string[] // names of every pack that includes the preset; its legacy `pack` when no pack lists it
  sprite: string
  isOwn: boolean
  isBuiltIn: boolean // no owner at all: an admin can overwrite it (a kept preset of a deleted account has an owner marker)
  updatedAt: string | null // ISO; null for a legacy document that has not been written since timestamps were added
  outline: Record<string, unknown> // its layers, their order and types, in the stored config's shape, for describing it on hover
}

/** Lets a client tell whether a cached copy of a preset is current. */
export const toUpdatedAt = (updatedAt: Date | undefined): string | null => (updatedAt ? updatedAt.toISOString() : null)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Sprite list of a preset config (`particle.sprites` or `logo.sprite`), in either stored shape: a bare array, or the older `{ value: [...] }` item. */
const spriteList = (config: Record<string, unknown>, section: 'particle' | 'logo' = 'particle'): unknown[] => {
  const layer = config[section]
  const sprites = isRecord(layer) ? layer[section === 'particle' ? 'sprites' : 'sprite'] : undefined
  const list = isRecord(sprites) ? sprites.value : sprites
  return Array.isArray(list) ? list : []
}

/** True when the config draws `url` as a particle sprite or as the logo. */
export const usesSprite = (config: Record<string, unknown>, url: string): boolean =>
  spriteList(config).includes(url) || spriteList(config, 'logo').includes(url)

const usesUserReference = (config: Record<string, unknown>): boolean => usesSprite(config, USER_REFERENCE)

const firstSprite = (config: Record<string, unknown>): string => {
  // A preset with Orbit off has no particle section, so its logo sprite stands in for the thumbnail.
  const first = spriteList(config)[0] ?? spriteList(config, 'logo')[0]
  return typeof first === 'string' ? first : 'fractaleye.png'
}

const isGlobalDefault = ({ name, userId }: PresetMeta): boolean => name === 'default' && !userId

// The repository returns rows in MongoDB natural order, which differs per database, so the global default is pinned first.
export const defaultFirst = (rows: PresetMeta[]): PresetMeta[] => [
  ...rows.filter(isGlobalDefault),
  ...rows.filter((p) => !isGlobalDefault(p)),
]

export class PresetService {
  /** What the viewer (null is signed out) is listed. The preset list and the name check of a save both follow this rule. */
  private async findVisible(viewerId: string | null): Promise<{ presets: PresetMeta[]; packs: PackMeta[] }> {
    const packs = await packRepository.findVisibleTo(viewerId)
    const listed = packs.filter(isBuiltInPack).flatMap((pack) => pack.presetIds ?? [])
    return { presets: await presetRepository.findVisibleTo(viewerId, listed), packs }
  }

  async listPresetsForViewer(viewerId: string | null): Promise<PublicPresetMeta[]> {
    const { presets: found, packs } = await this.findVisible(viewerId)
    const rows = defaultFirst(found)
    const packsByPreset = new Map<string, string[]>()
    for (const pack of packs) {
      for (const presetId of pack.presetIds ?? []) {
        packsByPreset.set(String(presetId), [...(packsByPreset.get(String(presetId)) ?? []), pack.name])
      }
    }
    return rows.map((p) => ({
      id: String(p._id),
      name: p.name,
      pack: p.pack ?? '',
      packs: packsByPreset.get(String(p._id)) ?? (p.pack ? [p.pack] : []),
      sprite: p.sprite,
      isOwn: !!viewerId && !!p.userId && p.userId === viewerId,
      isBuiltIn: !p.userId,
      updatedAt: toUpdatedAt(p.updatedAt),
      outline: p.config ?? {},
    }))
  }

  /** Any preset, for whoever has its id: the lists and shared links decide which ids a viewer learns. */
  async getPresetById(id: string): Promise<IPreset> {
    const preset = await presetRepository.findById(id)
    if (!preset) throw serviceError('Preset not found', 404)
    return preset
  }

  /**
   * The preset a shared link (`?preset=<pack slug>/<preset name>`) names, whoever made it: a user's preset is not in anyone else's list,
   * but its link opens for everyone. Null when there is none, or when the pack is premium: those are built-in, so they are in every
   * viewer's list, which knows whether this one may open them.
   */
  async findByLink(packName: string, presetName: string): Promise<PublicPresetMeta | null> {
    const pack = await packRepository.findBySlug(toSlug(packName))
    if (!pack || !canUsePack(pack, null, null)) return null
    const presetSlug = toSlug(presetName)
    const preset = (await presetRepository.findByIds(pack.presetIds ?? [])).find((row) => toSlug(row.name) === presetSlug)
    if (!preset) return null
    return {
      id: String(preset._id),
      name: preset.name,
      pack: pack.name,
      packs: [pack.name],
      sprite: preset.sprite,
      isOwn: false,
      isBuiltIn: !preset.userId,
      updatedAt: toUpdatedAt(preset.updatedAt),
      outline: preset.config ?? {},
    }
  }

  /** Names of the user's own saved presets that draw `url` (particle sprites or logo), in either stored shape. */
  async presetNamesUsingSprite(userId: string, url: string): Promise<string[]> {
    const rows = await presetRepository.findConfigsByUserId(userId)
    return rows.filter((row) => isRecord(row.config) && usesSprite(row.config, url)).map((row) => row.name)
  }

  /**
   * Whether the user may only preview this preset: every pack it is in is premium and closed to them. Pack membership is read the
   * way the client lists it (the packs that reference it, else its legacy `pack` name). A preset in no pack, the user's own, or one
   * that no longer exists is not a preview.
   */
  async isPreviewOnly(presetId: string, userId: string, viewer: Viewer): Promise<boolean> {
    const preset = await presetRepository.findById(presetId)
    if (!preset || (preset.userId && preset.userId === userId)) return false
    const listed = await packRepository.findByPresetId(String(preset._id))
    const packs = listed.length || !preset.pack ? listed : await packRepository.findByName(preset.pack)
    return packs.length > 0 && packs.every((p) => !canUsePack(p, userId, viewer.entitlements))
  }

  async savePreset(params: SavePresetParams): Promise<IPreset> {
    try {
      return await this.save(params)
    } catch (err) {
      // Another tour save of the account landed since the check: this one goes by the plan. It can be this same one sent twice at once,
      // which breaks the name too: the second try finds it saved. A name that really is taken is refused again.
      if (params.tourSave && (isTourSaveTakenError(err) || isNameTakenError(err))) return this.save(params)
      throw err
    }
  }

  private async save({ name: rawName, pack, config, userId, force, sourcePresetId, tourSave = false }: SavePresetParams): Promise<IPreset> {
    const name = normalizePresetName(rawName)
    const viewer = await entitlementService.forUser(userId)
    if (usesUserReference(config) && !viewer.isAdmin) {
      throw serviceError('Only admins can create presets that use @user', 403)
    }
    if (sourcePresetId && await this.isPreviewOnly(sourcePresetId, userId, viewer)) throw new PremiumPreviewError()
    // The user's own row of this name, matched by normalized name since older rows can hold inner whitespace runs. Overwriting it is
    // always allowed, even over the limit after a downgrade; only a new preset counts.
    // An exact stored-name row wins over a legacy spelling that merely normalizes to the same name.
    const ownRows = (await presetRepository.findVisibleTo(userId)).filter((row) => row.userId === userId)
    const own = ownRows.find((row) => row.name === name) ?? ownRows.find((row) => normalizePresetName(row.name) === name)
    // The preset that has the account's tour allowance, looked up only when the save depends on it.
    const needsTourPreset = tourSave || entitlementService.lockedOptions(config, viewer).length > 0
    const tourPreset = needsTourPreset ? await presetRepository.findTourSave(userId) : null
    const isTourPreset = own !== undefined && tourPreset !== null && String(own._id) === String(tourPreset._id)
    // Sent again because the first answer never arrived: it is saved already.
    const sent = tourSave && !force && own ? await presetRepository.findById(String(own._id)) : null
    if (sent && isDeepStrictEqual(sent.config, config)) return sent
    const usesAllowance = tourSave && tourPreset === null
    // Overwriting an own preset is checked too: after a downgrade it still loads, but can't be saved again with the option. The tour's
    // preset keeps the ones it has.
    if (!usesAllowance) entitlementService.assertOptionsAllowed(config, viewer, isTourPreset ? lockedOptionsIn(tourPreset.config) : [])
    if (!own) {
      await entitlementService.assertRoomFor(userId, 'savedPresets', viewer)
    }

    // A pack name with no pack behind it becomes a new pack of the user's, so check its quota before anything is written.
    const slug = toSlug(pack)
    const existingPack = slug ? await packRepository.findBySlug(slug) : null
    // Pack names are unique across users, and another user's pack is not listed, so say so instead of saving outside any pack.
    if (existingPack && !isBuiltInPack(existingPack) && existingPack.userId !== userId) throw serviceError('That pack name is taken', 422)
    if (slug && !existingPack) await entitlementService.assertRoomFor(userId, 'privatePacks', viewer)

    const fields = { name, pack, sprite: firstSprite(config), config }
    const builtInStored = viewer.isAdmin ? await this.findBuiltInStoredName(name) : undefined
    const builtIn = await this.isBuiltInSave(slug, existingPack, viewer, builtInStored !== undefined)
    // Saving over the user's own preset is an overwrite whatever else shares its label; only a new preset can conflict.
    // A built-in save never overwrites an own row, but does overwrite the built-in row of this exact name.
    const overwrites = builtIn ? builtInStored !== undefined : !!own
    if (!overwrites) await this.assertNameFree(name, userId, builtIn)
    const saved = builtIn
      ? await this.writeBuiltIn(fields, force, builtInStored)
      : await this.writePreset({ ...fields, userId, ...(usesAllowance && { tourSave: true as const }) }, force, own?.name)

    if (!slug) return saved
    const target: Pick<PackMeta, '_id' | 'userId'> = existingPack ?? await packService.createPack({ name: pack, userId })
    // Only the pack's owner (or an admin) adds to it; anyone else naming a built-in pack keeps just the legacy `pack` string.
    if (target.userId === userId || viewer.isAdmin) await packRepository.addPreset(target._id, saved._id)
    return saved
  }

  /**
   * Refuses a name whose label matches another preset, with or without `force`. A new preset is checked against what the user can
   * see. A built-in preset reaches every user, so it is checked against all presets, and creating one is the only time it is checked (overwriting a built-in row
   * of the same name is not a conflict). Labels are compared raw, before any @user templating the client may draw.
   */
  private async assertNameFree(name: string, userId: string, builtIn: boolean): Promise<void> {
    const label = toLabel(name)
    const rows = builtIn ? await presetRepository.findAllNames() : (await this.findVisible(userId)).presets
    if (rows.some((row) => toLabel(row.name) === label)) throw new NameConflictError()
  }

  /**
   * An admin's preset is a built-in one (no owner, everyone gets it) when it goes into a built-in pack, including a new pack the admin
   * makes (those are built-in too), or takes the name of a built-in preset, which it then overwrites.
   */
  private async isBuiltInSave(slug: string, existingPack: Pick<PackMeta, 'origin'> | null, viewer: Viewer, namesBuiltIn: boolean): Promise<boolean> {
    if (!viewer.isAdmin) return false
    // A pack stored before `origin` existed was made by the owner, so it reads as built-in.
    if (slug && (existingPack ? existingPack.origin !== 'creator' : true)) return true
    return namesBuiltIn
  }

  /** The stored name of the built-in row this name overwrites: the exact name, else a legacy row that only normalizes to it (inner whitespace runs). */
  private async findBuiltInStoredName(name: string): Promise<string | undefined> {
    if (await presetRepository.existsBuiltIn(name)) return name
    const rows = (await presetRepository.findAllNames()) ?? []
    return rows.find((row) => !row.userId && normalizePresetName(row.name) === name)?.name
  }

  private async writeBuiltIn(payload: BuiltInPresetData, force: boolean, storedName?: string): Promise<IPreset> {
    // A legacy row that only normalizes to this name is an overwrite too: creating would add a second row with the same label.
    if (storedName !== undefined && !force) throw serviceError('Preset already exists', 409, payload.name)
    if (force) return storedName !== undefined && storedName !== payload.name ? presetRepository.upsertBuiltIn(payload, storedName) : presetRepository.upsertBuiltIn(payload)
    try {
      return await presetRepository.createBuiltIn(payload)
    } catch (e: unknown) {
      if (isDuplicateKeyError(e)) throw serviceError('Preset already exists', 409, payload.name)
      throw e
    }
  }

  private async writePreset(payload: UpsertData, force: boolean, storedName?: string): Promise<IPreset> {
    if (storedName !== undefined && !force) throw serviceError('Preset already exists', 409, payload.name)
    if (force) return storedName !== undefined && storedName !== payload.name ? presetRepository.upsert(payload, storedName) : presetRepository.upsert(payload)
    try {
      return await presetRepository.create(payload)
    } catch (e: unknown) {
      if (isDuplicateKeyError(e) && !isTourSaveTakenError(e)) throw serviceError('Preset already exists', 409, payload.name)
      throw e
    }
  }
}

export const presetService = new PresetService()
