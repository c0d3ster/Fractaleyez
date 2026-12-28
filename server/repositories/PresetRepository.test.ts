import { MongoMemoryServer } from 'mongodb-memory-server'
import mongoose from 'mongoose'
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { presetRepository } from './PresetRepository.js'
import { Preset } from '../models/Preset.js'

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
        fractal: { family: 3, tour: 50, lockLayout: true },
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
      fractal: { family: 3, tour: 50 },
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
