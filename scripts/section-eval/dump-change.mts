// Writes the section features and the song change features of every stream in a levels directory (make-streams.py), for train_change.py.
//
//   tsx dump-change.mts <levels dir> <out dir> [--shard k/n] [--no-notes k/n]
//
// One SectionFeatures and one SongChangeFeatures over each whole stream, fed 50 ms ticks as the tracker feeds them. Writes <out>/<id>.feat
// (slots x features, float32) and <out>/names.json. A stream's pitch frames (<id>.pitch next to its levels) feed the note features;
// --no-notes k/n leaves them out for every nth stream, so the model also learns to go by the levels alone.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { OnsetDetector } from '../../packages/beatsense/src/onset/onset-detector.ts'
import { DEFAULT_ENABLED_BANDS } from '../../packages/beatsense/src/onset/onset-bands.ts'
import { FEATURE_NAMES, SectionFeatures } from '../../packages/beatsense/src/sections/section-features.ts'
import { CHANGE_FEATURE_NAMES, SongChangeFeatures } from '../../packages/beatsense/src/sections/song-change-features.ts'
import { BANDS, SOURCE_FPS, loadLevels, loadPitch, pitchOnFrame } from './stream.mts'

const args = process.argv.slice(2)
const [dir, out] = [args[0]!, args[1]!]
const shardAt = args.indexOf('--shard')
const [shard, shards] = (shardAt >= 0 ? args[shardAt + 1]! : '0/1').split('/').map(Number) as [number, number]
const dropAt = args.indexOf('--no-notes')
const [drop, drops] = (dropAt >= 0 ? args[dropAt + 1]! : '-1/1').split('/').map(Number) as [number, number]
mkdirSync(out, { recursive: true })
const names = [...FEATURE_NAMES, ...CHANGE_FEATURE_NAMES]
writeFileSync(join(out, 'names.json'), JSON.stringify(names))
const FRAME_MS = 1000 / SOURCE_FPS
const ids = readdirSync(dir).filter((name) => name.endsWith('.f32')).map((name) => name.slice(0, -4)).sort()
ids.forEach((id, n) => {
  if (n % shards !== shard) return
  const frames = loadLevels(dir, id)
  const pitch = Number(id) % drops === drop ? null : loadPitch(dir, id)
  const detector = new OnsetDetector(BANDS)
  const features = new SectionFeatures()
  const change = new SongChangeFeatures()
  const rows: number[] = []
  const levels = new Array<number>(BANDS).fill(0)
  let changeRow: Float64Array | null = null
  for (let f = 0; f < frames.length / BANDS; f++) {
    for (let b = 0; b < BANDS; b++) levels[b] = frames[f * BANDS + b]!
    const onset = detector.update(levels, FRAME_MS, 0, { enabledBands: DEFAULT_ENABLED_BANDS, sensitivity: 2, ignoreMs: 250, decayMs: 300 })
    const notes = pitchOnFrame(pitch, f)
    if (notes) change.notes(notes)
    const ticks = features.ticks
    const row = features.push(f * FRAME_MS, levels, onset.analysisBeat, null)
    if (features.ticks !== ticks) changeRow = change.tick(features.getLastTick().power) ?? changeRow
    if (row && changeRow) rows.push(...row, ...changeRow)
  }
  writeFileSync(join(out, `${id}.feat`), Buffer.from(Float32Array.from(rows).buffer))
})
console.error(`${ids.length} streams`)
