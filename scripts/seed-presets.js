// Seeds the global (unowned) presets into MongoDB.
//
//   pnpm seed                              seeds `default`, which is generated from configDefaults
//   pnpm seed --file presets.json          also seeds every preset in the file ({ name: { pack, sprite, config } })
//   pnpm seed --file presets.json fire ice limits the run to the named presets
//
// Each seeded preset joins the pack its `pack` names. A pack that does not exist yet is created free and built-in, owned by
// SEED_OWNER_ID (the Clerk user id of that database's admin, as for `pnpm seed-packs`), which is needed only then.
//
// The file is not committed: `pnpm export-presets` writes one from the database (scripts/presets.local.json).
import './loadEnv.js'

import fs from 'fs'
import path from 'path'
import mongoose from 'mongoose'
import { requireEnv } from '../server/env.ts'
import { configDefaults } from '../src/config/configDefaults.ts'
import { toStoredConfig } from '../src/config/storedConfig.ts'
import { Preset } from '../server/models/Preset.ts'
import { Pack } from '../server/models/Pack.ts'
import { toSlug } from '../server/services/PackService.ts'

const parseArgs = (args) => {
  const fileFlag = args.indexOf('--file')
  const file = fileFlag === -1 ? undefined : args[fileFlag + 1]
  if (fileFlag !== -1 && !file) throw new Error('--file needs a path')
  // Drop the flag and its path only when the flag is there; with no --file, every arg is a preset name.
  const names = args.filter((arg, i) => fileFlag === -1 || (i !== fileFlag && i !== fileFlag + 1))
  return { file, names }
}

// The default preset is the default look, so it is built from configDefaults and never stored or edited as data.
const defaultPreset = () => ({
  pack: 'Essentials',
  sprite: configDefaults.particle.sprites.value[0],
  config: toStoredConfig(configDefaults),
})

const loadPresets = (file) => {
  const fromFile = file ? JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')) : {}
  return { ...fromFile, default: defaultPreset() }
}

const seed = async () => {
  const { file, names: only } = parseArgs(process.argv.slice(2))
  const presets = loadPresets(file)
  const unknown = only.filter(name => !(name in presets))
  if (unknown.length) throw new Error(`Unknown preset(s): ${unknown.join(', ')}`)

  await mongoose.connect(requireEnv.MONGO_URI())
  console.info('Connected to MongoDB')

  const selected = Object.entries(presets).filter(([name]) => !only.length || only.includes(name))
  // Find the packs to create before writing anything, so a missing owner id stops the run instead of leaving it half done.
  const slugs = [...new Set(selected.map(([, data]) => toSlug(data.pack ?? '')).filter(Boolean))]
  const existing = new Set((await Pack.find({ slug: { $in: slugs } }, 'slug').lean()).map(pack => pack.slug))
  const missing = slugs.filter(slug => !existing.has(slug))
  const ownerId = process.env.SEED_OWNER_ID
  if (missing.length && !ownerId) {
    throw new Error(`SEED_OWNER_ID is required to create the missing pack(s): ${missing.join(', ')}`)
  }

  for (const [name, data] of selected) {
    // Target only global (unowned) rows so we never overwrite a user's preset with the same name.
    const preset = await Preset.findOneAndUpdate(
      { name, $or: [{ userId: { $exists: false } }, { userId: null }] },
      { name, pack: data.pack, sprite: data.sprite, config: data.config },
      { upsert: true, returnDocument: 'after', runValidators: true }
    )
    console.info(`Seeded: ${name}`)
    const slug = toSlug(data.pack ?? '')
    if (!slug) continue
    // Creates the pack the first time it is named (free and built-in), and adds the preset to it either way.
    const pack = await Pack.findOneAndUpdate(
      { slug },
      {
        $setOnInsert: { name: data.pack, slug, userId: ownerId, isPremium: false, origin: 'builtIn' },
        $addToSet: { presetIds: preset._id },
      },
      { upsert: true, returnDocument: 'before', runValidators: true }
    )
    if (!pack) console.info(`Created pack: ${data.pack} (free)`)
  }

  await mongoose.disconnect()
  console.info('Done')
}

seed().catch(err => {
  console.error(err)
  process.exit(1)
})
