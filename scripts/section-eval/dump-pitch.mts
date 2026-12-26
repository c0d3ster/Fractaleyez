// Writes each audio file's pitch frames (frontend/pitch.ts: 193 thirds of a semitone, twice a second), for the song change model's notes.
//
//   tsx dump-pitch.mts <audio dir> <out dir> [--shard k/n]
//
// Decodes with ffmpeg (mono, 44.1 kHz), feeds the samples in 735-sample frames as the worklet does, and writes <out>/<id>.pitch
// (frames x 193, float32), the id being the file name up to its first dot. Frame n covers the audio up to 0.74 + n / 2 s.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PITCH_BINS, PitchAnalyser } from '../../packages/beatsense/src/frontend/pitch.ts'

const args = process.argv.slice(2)
const [dir, out] = [args[0]!, args[1]!]
const shardAt = args.indexOf('--shard')
const [shard, shards] = (shardAt >= 0 ? args[shardAt + 1]! : '0/1').split('/').map(Number) as [number, number]
const RATE = 44100
const FRAME = RATE / 60
mkdirSync(out, { recursive: true })
readdirSync(dir).filter((name) => /\.(mp3|wav|flac|m4a)$/.test(name)).sort().forEach((name, n) => {
  const target = join(out, `${name.split('.')[0]}.pitch`)
  if (n % shards !== shard || existsSync(target)) return
  try {
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', join(dir, name), '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 })
    const pcm = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + Math.floor(raw.byteLength / 4) * 4))
    const notes = new PitchAnalyser(RATE)
    const frames: number[] = []
    for (let from = 0; from + FRAME <= pcm.length; from += FRAME) {
      notes.push(pcm.subarray(from, from + FRAME))
      const pitch = notes.read()
      if (pitch) frames.push(...pitch)
    }
    writeFileSync(target, Buffer.from(Float32Array.from(frames).buffer))
    if (frames.length % PITCH_BINS !== 0) throw new Error('bad frame count')
  } catch (error) {
    console.error(name, String(error).slice(0, 120))
  }
})
