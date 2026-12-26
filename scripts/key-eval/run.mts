// Reads the key of every audio file in a folder with the package's own code (PitchAnalyser, KeyReader), for scoring against labels.
//
//   tsx run.mts <audio dir> <out.json> [--shard k/n]
//
// Decodes with ffmpeg (mono, 44.1 kHz) and feeds the samples in 735-sample frames, as the worklet does. Writes { id: { final, at15, at30,
// at60, changes } }: the key index shown at the end and 15, 30 and 60 s in (0 to 11 major C to B, 12 to 23 minor, null for none yet), and
// how many times the shown key changed.
import { execFileSync } from 'node:child_process'
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PitchAnalyser } from '../../packages/beatsense/src/frontend/pitch.ts'
import { KeyReader } from '../../packages/beatsense/src/key/key-reader.ts'

const args = process.argv.slice(2)
const [dir, out] = [args[0]!, args[1]!]
const shardAt = args.indexOf('--shard')
const [shard, shards] = (shardAt >= 0 ? args[shardAt + 1]! : '0/1').split('/').map(Number) as [number, number]
const RATE = 44100
const FRAME = RATE / 60
const index = (reader: KeyReader): number | null => {
  const key = reader.getKey()
  return key ? key.tonic + (key.minor ? 12 : 0) : null
}
const result: Record<string, unknown> = {}
readdirSync(dir).filter((name) => /\.(mp3|wav|flac|m4a)$/.test(name)).sort().forEach((name, n) => {
  if (n % shards !== shard) return
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', join(dir, name), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 })
  const pcm = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4))
  const notes = new PitchAnalyser(RATE)
  const reader = new KeyReader()
  const at: Record<number, number | null> = {}
  let changes = 0
  let last: number | null = null
  for (let from = 0; from + FRAME <= pcm.length; from += FRAME) {
    notes.push(pcm.subarray(from, from + FRAME))
    const pitch = notes.read()
    if (pitch) {
      reader.push(pitch)
      const now = index(reader)
      if (last !== null && now !== last) changes++
      last = now
    }
    const seconds = (from + FRAME) / RATE
    for (const mark of [15, 30, 60]) if (at[mark] === undefined && seconds >= mark) at[mark] = index(reader)
  }
  result[name.replace(/\..*$/, '')] = { final: index(reader), at15: at[15] ?? null, at30: at[30] ?? null, at60: at[60] ?? null, changes, seconds: pcm.length / RATE }
})
writeFileSync(out, JSON.stringify(result))
