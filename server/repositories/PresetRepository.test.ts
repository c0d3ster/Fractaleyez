import { MongoMemoryServer } from 'mongodb-memory-server'
import mongoose from 'mongoose'
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { isTourSaveTakenError, presetRepository, UpsertData } from './PresetRepository.js'
import { Preset } from '../models/Preset.js'
import { DELETED_USER_ID } from '../models/User.js'
import { configDefaults } from '../../src/config/configDefaults.js'
import { toStoredConfig } from '../../src/config/storedConfig.js'

// connectDB() short-circuits on this cache (see UserRepository.test.ts).
const globalForMongoose = globalThis as unknown as {
  mongoose: { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null }
}

let mongod: MongoMemoryServer

beforeAll(async () => {
  mongod = await MongoMemoryServer.create()
  const conn = await mongoose.connect(mongod.getUri())
  globalForMongoose.mongoose = { conn, promise: Promise.resolve(conn) }
}, 60_000)

afterAll(async () => {
  await mongoose.disconnect()
  await mongod.stop()
})

beforeEach(async () => {
  await Preset.deleteMany({})
})

describe('PresetRepository preset outlines', () => {
  it('reads each preset\'s outline: its layer sections, order, types and feel values, and nothing else of the config', async () => {
    await Preset.create({
      name: 'stack',
      sprite: 's.png',
      config: {
        user: { speed: 2, sway: 1 },
        effects: { glow: true, kaleidoscopeSource: 'x' },
        color: { palette: ['custom'], customStops: ['#000000', '#ffffff'], rangeStart: 0.1, rangeEnd: 0.9, paletteReverse: true, palettePhase: 0.5, paletteCycles: 2, other: 1 },
        fractal: { family: 3, tour: 50, lockLayout: true, shapeRe: 0.1, shapeIm: 0.2 },
        particle: { particles: 7500, particleSize: 40, saturation: 0, sprites: ['a.png'] },
        orbit: { kind: 1, a: 5 },
        logo: { type: 'zoom', size: 1, spinSpeed: 2, sprite: ['a.png'] },
        video: { clips: ['galaxy.mp4'] },
        layers: { order: ['logo', 'fractal'], meta: { logo: { opacity: 0.5 } } },
      },
    })
    const [found] = await presetRepository.findVisibleTo(null)
    expect(found?.config).toEqual({
      user: { speed: 2 },
      effects: { glow: true },
      color: { palette: ['custom'], customStops: ['#000000', '#ffffff'], rangeStart: 0.1, rangeEnd: 0.9, paletteReverse: true, palettePhase: 0.5, paletteCycles: 2 },
      fractal: { family: 3, tour: 50, shapeRe: 0.1, shapeIm: 0.2 },
      particle: { particles: 7500, particleSize: 40, saturation: 0 },
      orbit: { kind: 1 },
      logo: { type: 'zoom', size: 1, sprite: ['a.png'] },
      video: { clips: ['galaxy.mp4'] },
      layers: { order: ['logo', 'fractal'], meta: { logo: { opacity: 0.5 } } },
    })
  })

  it('keeps a layer section that holds none of the outline fields, so the layer still reads as present', async () => {
    await Preset.create({ name: 'old', sprite: 's.png', config: { fractal: { lockLayout: true }, user: { sway: 1 } } })
    const [found] = await presetRepository.findVisibleTo(null)
    expect(found?.config).toEqual({ fractal: {}, user: {} })
  })

  it('reads the same outline for a preset found by id, as a shared link does', async () => {
    const { _id } = await Preset.create({ name: 'linked', sprite: 's.png', userId: 'someone', config: { fractal: { family: 2, tour: 50 } } })
    const [found] = await presetRepository.findByIds([_id])
    expect(found?.config).toEqual({ fractal: { family: 2, tour: 50 } })
  })
})

describe('PresetRepository tour saves', () => {
  const tourSave = (name: string, userId: string): UpsertData => ({ name, userId, sprite: 's.png', config: { orbit: { kind: 1 } }, tourSave: true })

  beforeAll(async () => {
    await Preset.init()
  })

  it('takes one per account, and says a second apart from a taken name', async () => {
    await presetRepository.create(tourSave('first', 'user_1'))
    await presetRepository.create(tourSave('first', 'user_2'))
    const second = await presetRepository.create(tourSave('second', 'user_1')).catch((err: unknown) => err)
    expect(isTourSaveTakenError(second)).toBe(true)
    const sameName = await presetRepository.create({ name: 'first', userId: 'user_1', sprite: 's.png', config: {} }).catch((err: unknown) => err)
    expect(sameName).toMatchObject({ code: 11000 })
    expect(isTourSaveTakenError(sameName)).toBe(false)
  })

  it('leaves any number of other presets to the account', async () => {
    const plain = { userId: 'user_1', sprite: 's.png', config: {} }
    await presetRepository.create({ ...plain, name: 'a' })
    await presetRepository.create({ ...plain, name: 'b' })
    expect(await presetRepository.findTourSave('user_1')).toBeNull()
  })

  it('finds it with its config as it was sent, still flagged after an overwrite', async () => {
    const config: Record<string, unknown> = JSON.parse(JSON.stringify(toStoredConfig(configDefaults)))
    await presetRepository.create({ ...tourSave('first', 'user_1'), config })
    expect((await presetRepository.findTourSave('user_1'))?.config).toStrictEqual(config)
    await presetRepository.upsert({ name: 'first', userId: 'user_1', sprite: 's.png', config: {} })
    expect((await presetRepository.findTourSave('user_1'))?.name).toBe('first')
  })

  it('gives the flag up when its owner is gone, so those of several can be kept', async () => {
    for (const userId of ['user_1', 'user_2']) await presetRepository.markOwnerDeleted(await presetRepository.create(tourSave('first', userId)))
    expect(await Preset.countDocuments({ userId: DELETED_USER_ID })).toBe(2)
    expect(await presetRepository.findTourSave(DELETED_USER_ID)).toBeNull()
  })
})
