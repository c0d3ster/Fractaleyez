// Experiment: the riser score and the snare/clap roll, per 250 ms slot, to try as extra section features.
//   tsx dump-extras.mts <levels dir> <out dir>      one <id>.ext per song: float32, slots x EXTRA_NAMES.length (row k ends at (k + 1) * 0.25 s)
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { DrumHits, DRUM_SENSITIVITY } from '../../packages/beatsense/src/drums/drum-hits.ts'
import { RiserDetector } from '../../packages/beatsense/src/risers/riser.ts'

export const EXTRA_NAMES = ['riser', 'riserMean4', 'riserMax10', 'roll1', 'roll2', 'roll4', 'roll8', 'rollAccel14', 'rollAccel28', 'rollGap', 'rollGapHalved', 'drums1', 'kick2']
const [dir, out] = [process.argv[2]!, process.argv[3]!]
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'names.json'), JSON.stringify(EXTRA_NAMES))
const BANDS = 5
const FRAME_MS = 1000 / 60
const SLOT_MS = 250
const SAME_HIT_MS = 45
const count = (hits: number[], t: number, ms: number): number => { let n = 0; for (let i = hits.length - 1; i >= 0 && hits[i]! > t - ms; i--) n++; return n }
const medianGap = (hits: number[], t: number): number => {
  const recent = hits.filter((h) => h <= t).slice(-4)
  if (recent.length < 3 || t - recent[recent.length - 1]! > 1000) return 2000
  const gaps = recent.slice(1).map((h, i) => h - recent[i]!).sort((a, b) => a - b)
  return Math.min(2000, gaps[Math.floor(gaps.length / 2)]!)
}
const ids = readdirSync(dir).filter((name) => name.endsWith('.f32')).map((name) => name.slice(0, -4)).sort()
for (const id of ids) {
  if (existsSync(join(out, `${id}.ext`))) continue
  const buffer = readFileSync(join(dir, `${id}.f32`))
  const frames = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.byteLength / 4)
  const drums = new DrumHits()
  const riser = new RiserDetector()
  const roll: number[] = []
  const all: number[] = []
  const kicks: number[] = []
  const scores: number[] = []
  const gaps: number[] = []
  let last = drums.getLastHits()
  const rows: number[] = []
  const levels = new Array<number>(BANDS).fill(0)
  const total = frames.length / BANDS
  let nextSlot = SLOT_MS
  for (let f = 0; f < total; f++) {
    for (let b = 0; b < BANDS; b++) levels[b] = frames[f * BANDS + b]!
    const t = f * FRAME_MS
    drums.push(t, levels, FRAME_MS, DRUM_SENSITIVITY)
    riser.push(t, levels)
    const now = drums.getLastHits()
    for (const kind of ['kick', 'hat', 'snare', 'clap'] as const) {
      const at = now[kind]
      if (at === null || at === last[kind]) continue
      all.push(at)
      if (kind === 'kick') kicks.push(at)
      if ((kind === 'snare' || kind === 'clap') && (roll.length === 0 || at - roll[roll.length - 1]! >= SAME_HIT_MS)) roll.push(at)
    }
    last = now
    if (t + FRAME_MS < nextSlot) continue
    nextSlot += SLOT_MS
    scores.push(riser.getScore())
    const gap = medianGap(roll, t)
    gaps.push(gap)
    const [r1, r2, r4, r8] = [count(roll, t, 1000), count(roll, t, 2000) / 2, count(roll, t, 4000) / 4, count(roll, t, 8000) / 8]
    const then = gaps[Math.max(0, gaps.length - 1 - 16)]!
    rows.push(
      scores[scores.length - 1]!, scores.slice(-16).reduce((a, b) => a + b, 0) / Math.min(16, scores.length), Math.max(...scores.slice(-40)),
      r1, r2, r4, r8, Math.log2((r1 + 0.25) / (r4 + 0.25)), Math.log2((r2 + 0.25) / (r8 + 0.25)), gap, Math.log2(then / gap),
      count(all, t, 1000), count(kicks, t, 2000) / 2,
    )
  }
  writeFileSync(join(out, `${id}.ext`), Buffer.from(Float32Array.from(rows).buffer))
}
console.error(`${ids.length} songs`)
