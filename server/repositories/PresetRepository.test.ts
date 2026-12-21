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

describe('PresetRepository.findAll', () => {
  it('reads each preset\'s outline: its layer sections, order and types, and nothing else of the config', async () => {
    await Preset.create({
      name: 'stack',
      sprite: 's.png',
      config: {
        user: { speed: 2 },
        fractal: { family: 3, tour: 50 },
        particle: { particles: 7500, sprites: ['a.png'] },
        orbit: { kind: 1, a: 5 },
        logo: { type: 'zoom', size: 1 },
        video: { clips: ['galaxy.mp4'] },
        layers: { order: ['logo', 'fractal'], meta: { logo: { opacity: 0.5 } } },
      },
    })
    const [found] = await presetRepository.findAll()
    expect(found?.config).toEqual({
      fractal: { family: 3 },
      particle: { particles: 7500 },
      orbit: { kind: 1 },
      logo: { type: 'zoom' },
      video: { clips: ['galaxy.mp4'] },
      layers: { order: ['logo', 'fractal'], meta: { logo: { opacity: 0.5 } } },
    })
  })

  it('keeps a layer section that holds none of the outline fields, so the layer still reads as present', async () => {
    await Preset.create({ name: 'old', sprite: 's.png', config: { fractal: { tour: 50 }, user: { speed: 1 } } })
    const [found] = await presetRepository.findAll()
    expect(found?.config).toEqual({ fractal: {} })
  })
})
