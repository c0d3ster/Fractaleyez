import { Types } from 'mongoose'
import { connectDB } from '../db.js'
import { Preset, IPreset } from '../models/Preset.js'
import { DELETED_USER_ID } from '../models/User.js'

export type PresetMeta = {
  _id: Types.ObjectId
  name: string
  pack?: string
  sprite: string
  userId?: string
  updatedAt?: Date
  /** The few config fields the list describes a preset by (see OUTLINE_FIELDS); a section it leaves out is `{}` when the preset has it. */
  config?: Record<string, unknown>
}

/**
 * What the preset list reads from each config to describe a preset on hover: which layers it has, their order and on/off, each layer's
 * type, and the few values its feel is told from. MongoDB returns a section the preset stores as `{}` even when none of these fields are in it, so a layer's presence still shows.
 */
const OUTLINE_FIELDS = [
  'config.layers config.fractal.family config.fractal.tour config.orbit.kind config.particle.particles config.logo.type config.logo.zoom config.logo.sprite config.video.clips',
  // What its small picture picks between a logo and particles by: how big each is drawn.
  'config.particle.particleSize config.logo.size',
  // A hand-picked shape, which its fractal's small picture is drawn at.
  'config.fractal.shapeRe config.fractal.shapeIm',
  // Its feel: pace, colors and the effects that are on. Saturation used to live in the particle section, and older presets still store it there.
  'config.user.speed config.user.rotationSpeed config.color.palette config.color.saturation config.particle.saturation config.color.paletteHardEdge',
  // With the palette, what its color strip and its fractal's small picture in the list are drawn from.
  'config.color.customStops config.color.rangeStart config.color.rangeEnd config.color.paletteReverse config.color.paletteCycles config.color.palettePhase',
  'config.effects.kaleidoscope config.effects.kaleidoscopeCount config.effects.shockwave config.effects.glow config.effects.cyclone',
  'config.effects.wobWob config.effects.switcheroo config.effects.colorShift',
].join(' ')
const LIST_FIELDS = `_id name pack sprite userId updatedAt ${OUTLINE_FIELDS}`

/** `userId` is missing on a built-in preset. */
export type PresetNameRow = Pick<PresetMeta, 'name' | 'userId'>

export type PresetConfigRow = {
  name: string
  config: Record<string, unknown>
}

const isDuplicateKeyError = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && 'code' in err && (err as { code: unknown }).code === 11000

/** The account already has its tour save: the one duplicate that is not about the name. */
export const isTourSaveTakenError = (err: unknown): boolean =>
  isDuplicateKeyError(err) && typeof err === 'object' && err !== null && 'keyPattern' in err
  && typeof err.keyPattern === 'object' && err.keyPattern !== null && !('name' in err.keyPattern)

/** Presets that outlive any account: the seeded global ones (no owner), and those kept after their owner deleted their account. */
const kept = { $or: [{ userId: { $exists: false } }, { userId: null }, { userId: DELETED_USER_ID }] }

/** The seeded and admin-saved built-in presets: no owner, everyone gets them. */
const builtInOnly = { $or: [{ userId: { $exists: false } }, { userId: null }] }

export type UpsertData = {
  name: string
  pack?: string
  sprite: string
  config: Record<string, unknown>
  userId: string
  /** Left out, an overwritten preset keeps the flag it has. */
  tourSave?: true
}

/** A built-in preset has no owner. */
export type BuiltInPresetData = Omit<UpsertData, 'userId' | 'tourSave'>

export class PresetRepository {
  /**
   * Every preset a viewer (null is signed out) is listed: the built-in and kept ones, those a built-in pack lists
   * (`builtInPackPresetIds`), and their own. Never another user's.
   */
  async findVisibleTo(viewerId: string | null, builtInPackPresetIds: Types.ObjectId[] = []): Promise<PresetMeta[]> {
    await connectDB()
    const everyones = [...kept.$or, { _id: { $in: builtInPackPresetIds } }]
    return Preset.find({ $or: viewerId ? [...everyones, { userId: viewerId }] : everyones }, LIST_FIELDS).lean<PresetMeta[]>()
  }

  async findByIds(ids: Types.ObjectId[]): Promise<PresetMeta[]> {
    await connectDB()
    if (ids.length === 0) return []
    return Preset.find({ _id: { $in: ids } }, LIST_FIELDS).lean<PresetMeta[]>()
  }

  async findBuiltInByName(name: string): Promise<IPreset | null> {
    await connectDB()
    return Preset.findOne({ name, ...builtInOnly })
  }

  async findById(id: string): Promise<IPreset | null> {
    await connectDB()
    if (!Types.ObjectId.isValid(id)) return null
    return Preset.findById(id)
  }

  /** The preset the account's tour allowance went to, or null while it is unused. */
  async findTourSave(userId: string): Promise<IPreset | null> {
    await connectDB()
    return Preset.findOne({ userId, tourSave: true })
  }

  async countByUserId(userId: string): Promise<number> {
    await connectDB()
    return Preset.countDocuments({ userId })
  }

  /** Name and config of every preset the user saved, for checks that read inside the config (which sprites it uses). */
  async findConfigsByUserId(userId: string): Promise<PresetConfigRow[]> {
    await connectDB()
    return Preset.find({ userId }, 'name config').lean<PresetConfigRow[]>()
  }

  async findByUserId(userId: string): Promise<PresetMeta[]> {
    await connectDB()
    return Preset.find({ userId }, '_id name pack sprite userId updatedAt').lean<PresetMeta[]>()
  }

  async deleteByIds(ids: Types.ObjectId[]): Promise<void> {
    await connectDB()
    if (ids.length === 0) return
    await Preset.deleteMany({ _id: { $in: ids } })
  }

  /**
   * Hands a preset that outlives its owner's account to the deleted-user marker. Names are unique per owner, so when another
   * deleted account already left a preset with this name, it is renamed with the end of its id. The tour flag goes: it is one per
   * owner too, and the marker stands for many.
   */
  async markOwnerDeleted(preset: Pick<PresetMeta, '_id' | 'name'>): Promise<void> {
    await connectDB()
    try {
      await Preset.updateOne({ _id: preset._id }, { $set: { userId: DELETED_USER_ID }, $unset: { tourSave: 1 } })
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err
      const name = `${preset.name} (${String(preset._id).slice(-6)})`
      await Preset.updateOne({ _id: preset._id }, { $set: { userId: DELETED_USER_ID, name }, $unset: { tourSave: 1 } })
    }
  }

  /** Whether a kept or global preset shows this image, as its thumbnail or in its particle or logo sprites (either stored shape). */
  async keptPresetUsesSprite(url: string): Promise<boolean> {
    await connectDB()
    const usesUrl = [
      { sprite: url },
      { 'config.particle.sprites': url },
      { 'config.particle.sprites.value': url },
      { 'config.logo.sprite': url },
      { 'config.logo.sprite.value': url },
    ]
    return (await Preset.exists({ $and: [kept, { $or: usesUrl }] })) !== null
  }

  /** Name and owner of every preset, for the checks of a save that every user will see (an admin's built-in preset). */
  async findAllNames(): Promise<PresetNameRow[]> {
    await connectDB()
    return Preset.find({}, '-_id name userId').lean<PresetNameRow[]>()
  }

  async existsForUser(name: string, userId: string): Promise<boolean> {
    await connectDB()
    return (await Preset.exists({ name, userId })) !== null
  }

  async existsBuiltIn(name: string): Promise<boolean> {
    await connectDB()
    return (await Preset.exists({ name, ...builtInOnly })) !== null
  }

  /** Fails with a duplicate key error when a built-in preset already has the name. */
  async createBuiltIn(data: BuiltInPresetData): Promise<IPreset> {
    await connectDB()
    return Preset.create(data)
  }

  /** `storedName` is the name the row was saved under when it differs from the normalized `data.name`; the row is renamed. */
  async upsertBuiltIn(data: BuiltInPresetData, storedName?: string): Promise<IPreset> {
    await connectDB()
    const result = await Preset.findOneAndUpdate(
      { name: storedName ?? data.name, ...builtInOnly },
      data,
      { upsert: true, returnDocument: 'after' }
    )
    if (!result) throw new Error('Upsert failed')
    return result
  }

  async create(data: UpsertData): Promise<IPreset> {
    await connectDB()
    return Preset.create(data)
  }

  /** `storedName` is the name the row was saved under when it differs from the normalized `data.name` (older rows kept inner whitespace runs); the row is renamed. */
  async upsert(data: UpsertData, storedName?: string): Promise<IPreset> {
    await connectDB()
    const { name, userId, ...fields } = data
    const result = await Preset.findOneAndUpdate(
      { name: storedName ?? name, userId },
      { name, userId, ...fields },
      { upsert: true, returnDocument: 'after' }
    )
    if (!result) throw new Error('Upsert failed')
    return result
  }
}

export const presetRepository = new PresetRepository()
