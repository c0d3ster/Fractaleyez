// One-off: removes the Emorfik pack and its presets, and turns `blackout` into a preset with every layer off (it used
// the Emorfik barbed wire sprite). The media files were deleted from public/ in the same change.
//
//   pnpm tsx scripts/remove-emorfik.js                          dry run on dev (default): reports what would change
//   pnpm tsx scripts/remove-emorfik.js --apply                  writes to dev
//   pnpm tsx scripts/remove-emorfik.js --env=production --apply writes to prod
//
// Safe to re-run: a second run finds nothing to remove.
import './loadEnv.js'

import mongoose from 'mongoose'
import { requireEnv } from '../server/env.ts'
import { Pack } from '../server/models/Pack.ts'
import { Preset } from '../server/models/Preset.ts'

const PACK_SLUG = 'emorfik'
const PACK_NAME = 'Emorfik'
const BLACKOUT = 'blackout'
// Thumbnail for blackout in the preset list, replacing barbwire.png.
const BLACKOUT_SPRITE = 'fractaleye.png'

const REMOVED_FILES = [
  'EMORFIK10.mp4', 'EMORFIK13.mp4', 'EMORFIK14.mp4', 'EMORFIK16.mp4', 'EMORFIKHead.mp4', 'EMORFIKHead2.mp4',
  'EMORFIKLogoSpin.mp4', 'EmorfikIntro.mp4', 'EmorfikChromeLogo.png', 'EmorfikRed.png', 'emorfik.png', 'barbwire.png',
]

// Layer sections; a preset with none of them and orbit marked off loads with every layer off (see toStoredLayers).
const LAYER_SECTIONS = ['video', 'fractal', 'orbit', 'particle', 'logo']

const globalOnly = { $or: [{ userId: { $exists: false } }, { userId: null }] }

const usesRemovedFile = (value) => {
  const text = JSON.stringify(value ?? {})
  return REMOVED_FILES.some(file => text.includes(`"${file}"`) || text.includes(`/${file}"`))
}

const blackoutConfig = (config) => {
  const kept = Object.fromEntries(Object.entries(config ?? {}).filter(([section]) => !LAYER_SECTIONS.includes(section)))
  return { ...kept, layers: { meta: { orbit: { enabled: false } } } }
}

const run = async () => {
  const apply = process.argv.includes('--apply')
  await mongoose.connect(requireEnv.MONGO_URI())
  console.info(`Connected to ${mongoose.connection.name} (${apply ? 'APPLY' : 'dry run'})`)

  const pack = await Pack.findOne({ slug: PACK_SLUG }).lean()
  const packMemberIds = (pack?.presetIds ?? []).map(String)
  const candidates = await Preset.find({
    $and: [globalOnly, { $or: [{ pack: PACK_NAME }, { _id: { $in: packMemberIds } }] }, { name: { $ne: BLACKOUT } }],
  }).lean()

  // A preset another pack also lists stays, so removing Emorfik never takes a preset out of a pack that keeps it.
  const toDelete = []
  for (const preset of candidates) {
    const others = await Pack.find({ presetIds: preset._id, slug: { $ne: PACK_SLUG } }, 'name').lean()
    if (others.length > 0) {
      console.warn(`Keeping ${preset.name}: also in ${others.map(other => other.name).join(', ')}`)
      continue
    }
    toDelete.push(preset)
  }

  console.info(`Pack ${PACK_NAME}: ${pack ? `found (${packMemberIds.length} presets)` : 'not found'}`)
  console.info(`Presets to delete (${toDelete.length}): ${toDelete.map(preset => preset.name).join(', ') || 'none'}`)

  const blackout = await Preset.findOne({ name: BLACKOUT, ...globalOnly }).lean()
  const nextBlackout = blackout && blackoutConfig(blackout.config)
  if (blackout) {
    console.info(`blackout: sections ${Object.keys(blackout.config ?? {}).join(',')} -> ${Object.keys(nextBlackout).join(',')}, sprite ${blackout.sprite} -> ${BLACKOUT_SPRITE}`)
  } else {
    console.info('blackout: not found')
  }

  if (apply) {
    const ids = toDelete.map(preset => preset._id)
    if (ids.length > 0) {
      await Pack.updateMany({ presetIds: { $in: ids } }, { $pull: { presetIds: { $in: ids } } })
      await Preset.deleteMany({ _id: { $in: ids } })
    }
    if (pack) await Pack.deleteOne({ _id: pack._id })
    // Through Mongoose so updatedAt moves and browsers drop their cached copy (see presetBodyCache).
    if (blackout) await Preset.updateOne({ _id: blackout._id }, { $set: { config: nextBlackout, sprite: BLACKOUT_SPRITE } })
    console.info('Applied')
  }

  // Anything left that still points at a deleted file (users' own presets included) would show a missing image or clip.
  const leftovers = []
  for await (const preset of Preset.find({}, 'name userId sprite config').lean()) {
    if (toDelete.some(deleted => String(deleted._id) === String(preset._id))) continue
    if (preset.name === BLACKOUT && !preset.userId) continue
    if (usesRemovedFile({ sprite: preset.sprite, config: preset.config })) leftovers.push(`${preset.name}${preset.userId ? ` (user ${preset.userId})` : ''}`)
  }
  console.info(`Other presets still using a removed file (${leftovers.length}): ${leftovers.join(', ') || 'none'}`)

  await mongoose.disconnect()
}

run().catch((err) => {
  console.error(err)
  process.exit(1)
})
