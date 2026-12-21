import { Types } from 'mongoose'
import { connectDB } from '../db.js'
import { Pack, IPack } from '../models/Pack.js'
import type { PackOrigin } from '../models/Pack.js'
import { DELETED_USER_ID } from '../models/User.js'

export type PackMeta = {
  _id: Types.ObjectId
  name: string
  slug: string
  userId: string // DELETED_USER_ID on a pack kept after its owner deleted their account
  description?: string
  isPremium: boolean
  price?: number
  origin?: PackOrigin // absent on packs stored before it existed: all owner-made, so read as builtIn
  presetIds?: Types.ObjectId[] // absent on packs written before membership moved here
}

export type CreatePackData = {
  name: string
  slug: string
  userId: string
  description?: string
  isPremium?: boolean
  price?: number
  origin: PackOrigin
}

export class PackRepository {
  /** The packs a viewer (null is signed out) may know about: the built-in ones, those kept after an account deletion, and their own. */
  async findVisibleTo(viewerId: string | null): Promise<PackMeta[]> {
    await connectDB()
    const creator: PackOrigin = 'creator'
    // `$ne` also matches packs stored before `origin` existed, which are built-in.
    const everyones = [{ origin: { $ne: creator } }, { userId: DELETED_USER_ID }]
    return Pack.find({ $or: viewerId ? [...everyones, { userId: viewerId }] : everyones }).lean<PackMeta[]>()
  }

  async findByUserId(userId: string): Promise<PackMeta[]> {
    await connectDB()
    return Pack.find({ userId }).lean<PackMeta[]>()
  }

  async countByUserId(userId: string): Promise<number> {
    await connectDB()
    return Pack.countDocuments({ userId })
  }

  /** Packs (of any owner) that list at least one of these presets. */
  async findContainingPresets(presetIds: Types.ObjectId[]): Promise<PackMeta[]> {
    await connectDB()
    if (presetIds.length === 0) return []
    return Pack.find({ presetIds: { $in: presetIds } }).lean<PackMeta[]>()
  }

  async deleteByIds(ids: Types.ObjectId[]): Promise<void> {
    await connectDB()
    if (ids.length === 0) return
    await Pack.deleteMany({ _id: { $in: ids } })
  }

  /** Hands packs that outlive their owner's account to the deleted-user marker. */
  async markOwnerDeleted(ids: Types.ObjectId[]): Promise<void> {
    await connectDB()
    if (ids.length === 0) return
    await Pack.updateMany({ _id: { $in: ids } }, { $set: { userId: DELETED_USER_ID } })
  }

  /** Drops deleted presets from every pack's membership. */
  async removePresetsFromAll(presetIds: Types.ObjectId[]): Promise<void> {
    await connectDB()
    if (presetIds.length === 0) return
    await Pack.updateMany({ presetIds: { $in: presetIds } }, { $pull: { presetIds: { $in: presetIds } } })
  }

  /** The packs whose membership lists this preset. */
  async findByPresetId(presetId: Types.ObjectId | string): Promise<PackMeta[]> {
    await connectDB()
    return Pack.find({ presetIds: presetId }).lean<PackMeta[]>()
  }

  /** Packs by name, for a preset that only has the legacy `pack` string. */
  async findByName(name: string): Promise<PackMeta[]> {
    await connectDB()
    return Pack.find({ name }).lean<PackMeta[]>()
  }

  async findBySlug(slug: string): Promise<IPack | null> {
    await connectDB()
    return Pack.findOne({ slug })
  }

  /** Adds a preset to a pack's membership; a no-op when it is already listed. */
  async addPreset(packId: Types.ObjectId, presetId: Types.ObjectId): Promise<void> {
    await connectDB()
    await Pack.updateOne({ _id: packId }, { $addToSet: { presetIds: presetId } })
  }

  async create(data: CreatePackData): Promise<IPack> {
    await connectDB()
    return Pack.create(data)
  }
}

export const packRepository = new PackRepository()
