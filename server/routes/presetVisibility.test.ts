import { MongoMemoryServer } from 'mongodb-memory-server'
import express from 'express'
import mongoose from 'mongoose'
import request from 'supertest'
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import { presetLinkHandler } from './presetLinkHandler.js'
import { verifyAuth, AuthUnauthorizedError } from '../auth.js'
import { Pack } from '../models/Pack.js'
import { Preset } from '../models/Preset.js'
import { DELETED_USER_ID } from '../models/User.js'
import { getConfigHandler } from '../routes/getConfigHandler.js'
import { packsHandler } from '../routes/packsHandler.js'
import { presetHandler } from '../routes/presetHandler.js'
import { presetsHandler } from '../routes/presetsHandler.js'

// Every endpoint that returns presets or packs, against a real database: nobody is listed another user's, but a shared link opens it.
vi.mock('../auth.js', () => ({
  AuthUnauthorizedError: class AuthUnauthorizedError extends Error {},
  verifyAuth: vi.fn(),
}))

// Same connectDB() cache seeding as UserRepository.test.ts.
const globalForMongoose = globalThis as unknown as {
  mongoose: { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null }
}

let mongod: MongoMemoryServer

const app = express()
app.get('/api/presets', presetsHandler)
app.get('/api/preset', presetHandler)
app.get('/api/packs', packsHandler)
app.get('/api/presetLink', presetLinkHandler)
app.get('/api/getConfig/:name', getConfigHandler)

/** The token is the user id here. */
const get = (path: string, viewer?: string): request.Test => {
  const req = request(app).get(path)
  return viewer ? req.set('Authorization', viewer) : req
}

const namesOf = (body: { name: string }[]): string[] => body.map(({ name }) => name).sort()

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
  vi.mocked(verifyAuth).mockReset().mockImplementation(async (header) => {
    if (!header || header === 'bad') throw new AuthUnauthorizedError()
    return header
  })
  await Preset.deleteMany({})
  await Pack.deleteMany({})
  const make = (name: string, userId?: string): Promise<{ _id: mongoose.Types.ObjectId }> =>
    Preset.create({ name, sprite: 's.png', config: { from: name }, userId })
  await make('builtIn')
  await make('kept', DELETED_USER_ID)
  const listed = await make('adminListed', 'admin')
  await make('adminDraft', 'admin')
  const secret1 = await make('secret1', 'user_1')
  const secret2 = await make('secret2', 'user_2')
  await Pack.create({ name: 'Essentials', slug: 'essentials', userId: 'admin', origin: 'builtIn', presetIds: [listed._id] })
  const premium = await make('premium')
  await Pack.create({ name: 'Galaxy', slug: 'galaxy', userId: 'admin', origin: 'builtIn', isPremium: true, presetIds: [premium._id] })
  await Pack.create({ name: 'Legacy', slug: 'legacy', userId: 'admin' })
  await Pack.create({ name: 'Mine1', slug: 'mine1', userId: 'user_1', origin: 'creator', presetIds: [secret1._id] })
  await Pack.create({ name: 'Mine2', slug: 'mine2', userId: 'user_2', origin: 'creator', presetIds: [secret2._id] })
})

const EVERYONES = ['adminListed', 'builtIn', 'kept', 'premium']

describe('what each viewer is sent', () => {
  it("lists the built-in, kept and own presets, never another user's", async () => {
    expect(namesOf((await get('/api/presets')).body)).toEqual(EVERYONES)
    expect(namesOf((await get('/api/presets', 'user_1')).body)).toEqual([...EVERYONES, 'secret1'])
    expect(namesOf((await get('/api/presets', 'user_2')).body)).toEqual([...EVERYONES, 'secret2'])
  })

  it("lists the built-in and own packs, never another user's", async () => {
    expect(namesOf((await get('/api/packs')).body)).toEqual(['Essentials', 'Galaxy', 'Legacy'])
    expect(namesOf((await get('/api/packs', 'user_1')).body)).toEqual(['Essentials', 'Galaxy', 'Legacy', 'Mine1'])
  })

  it("opens another user's preset from its shared link, signed out too, without the owner id in either answer", async () => {
    const link = await get('/api/presetLink?pack=mine1&preset=secret1')
    expect(link.body).toMatchObject({ name: 'secret1', pack: 'Mine1', packs: ['Mine1'], isOwn: false, isBuiltIn: false })
    const opened = await get(`/api/preset?id=${link.body.id}`)
    expect(opened.body).toMatchObject({ name: 'secret1', config: { from: 'secret1' } })
    for (const { body } of [link, opened]) expect(JSON.stringify(body)).not.toContain('user_1')
  })

  it('answers 404 for a link that names nothing, or a preset of another pack or a premium one', async () => {
    for (const query of ['pack=mine1&preset=nope', 'pack=nope&preset=secret1', 'pack=mine1&preset=secret2', 'pack=galaxy&preset=premium']) {
      expect((await get(`/api/presetLink?${query}`)).status).toBe(404)
    }
    expect((await get('/api/presetLink?pack=mine1')).status).toBe(400)
  })

  it('opens every preset it lists', async () => {
    const { body } = await get('/api/presets')
    for (const { id } of body as { id: string }[]) expect((await get(`/api/preset?id=${id}`)).status).toBe(200)
  })

  it('gives a config by name for built-in presets only', async () => {
    expect((await get('/api/getConfig/builtIn')).body).toEqual({ from: 'builtIn' })
    expect((await get('/api/getConfig/secret1')).status).toBe(404)
    const id = String((await Preset.findOne({ name: 'secret1' }))?._id)
    expect((await get(`/api/getConfig/${id}`)).status).toBe(404)
  })
})
