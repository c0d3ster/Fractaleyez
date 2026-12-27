// Finds the people in the built-in clips ahead of time and writes them to public/clip-outlines/<clip>.outlines (src/visualization/
// person-mask/outline-file.ts), so the app plays them instead of running the people model on a clip it already knows. Run it after adding or
// replacing a clip. Where the largest person is goes to src/config/clipFocus.json, for the crop that follows them (focus-path.ts). It is the app's model and decoding on the CPU, so it needs no GPU, and it takes about a second a frame.
//
//   pnpm clip-outlines                  every clip in the Video picker
//   pnpm clip-outlines shuffling.mp4    only that one
//
// The model is downloaded from the production bucket, or read from PEOPLE_MODEL_PATH (seg-nano-fp16.pack8). Needs ffmpeg and ffprobe.
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import * as ort from 'onnxruntime-web'

import { PEOPLE_MODEL_FILES } from '../src/config/peopleModel.config.ts'
import { clipOutlinesUrl, clipUrl, isLiveClip, videoConfig } from '../src/config/video.config.ts'
import { decode, PERSON } from '../src/visualization/person-mask/decode.ts'
import { shapesFromGrids } from '../src/visualization/person-mask/masks.ts'
import { CUTOFF, INPUT_SIZE } from '../src/visualization/person-mask/model-settings.ts'
import { FOCUS_RATE, focusPath } from '../src/visualization/person-mask/focus-path.ts'
import { dropBlips, packOutlines } from '../src/visualization/person-mask/outline-file.ts'
import { unpack8 } from '../src/visualization/person-mask/pack8.ts'
import { preprocess } from '../src/visualization/person-mask/preprocess.ts'

const PUBLIC_DIR = join(import.meta.dirname, '../public')
const FOCUS_FILE = join(import.meta.dirname, '../src/config/clipFocus.json')
const MODEL_HOST = 'https://assets.fractaleyez.com'
const FRAME_BYTES = INPUT_SIZE * INPUT_SIZE * 4

const readModel = async () => {
  const { key, sha256 } = PEOPLE_MODEL_FILES.model
  const local = process.env.PEOPLE_MODEL_PATH
  const packed = new Uint8Array(local ? readFileSync(local) : await (await fetch(`${MODEL_HOST}/${key}`)).arrayBuffer())
  if (createHash('sha256').update(packed).digest('hex') !== sha256) throw new Error('This is not the model the app uses')
  return unpack8(packed)
}

const probe = (file) => {
  const [width, height, rate] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate', '-of', 'csv=p=0', file]).toString().trim().split(',')
  const [top, bottom] = rate.split('/').map(Number)
  return { width: Number(width), height: Number(height), fps: top / bottom }
}

/** Every frame of a clip, squeezed into the model's square like the app does. */
const readFrames = async function* (file) {
  const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${INPUT_SIZE}:${INPUT_SIZE}:flags=area`, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], { stdio: ['ignore', 'pipe', 'inherit'] })
  let rest = Buffer.alloc(0)
  for await (const chunk of ffmpeg.stdout) {
    rest = Buffer.concat([rest, chunk])
    for (; rest.length >= FRAME_BYTES; rest = rest.subarray(FRAME_BYTES)) yield new Uint8ClampedArray(rest.subarray(0, FRAME_BYTES))
  }
}

const findPeople = async (session, data, width, height) => {
  const input = new ort.Tensor('float32', preprocess({ data, width: INPUT_SIZE, height: INPUT_SIZE }, INPUT_SIZE), [1, 3, INPUT_SIZE, INPUT_SIZE])
  const { dets, labels, masks } = await session.run({ [session.inputNames[0]]: input })
  const people = decode({ boxes: dets.data, logits: labels.data, width, height, threshold: CUTOFF }).filter(({ classId }) => classId === PERSON)
  const [, , gridHeight, gridWidth] = masks.dims
  return { gridWidth, gridHeight, people: shapesFromGrids(people, masks.data, gridWidth, gridHeight, width, height) }
}

const saveFocus = (clip, path) => {
  const { [clip]: _, ...others } = JSON.parse(readFileSync(FOCUS_FILE, 'utf8'))
  writeFileSync(FOCUS_FILE, `${JSON.stringify(path ? { ...others, [clip]: { rate: FOCUS_RATE, path } } : others)}\n`)
}

const saveClip = async (session, clip) => {
  const file = join(PUBLIC_DIR, clipUrl(clip, false))
  const { width, height, fps } = probe(file)
  const frames = []
  let grid = { width: 0, height: 0 }
  for await (const data of readFrames(file)) {
    const { gridWidth, gridHeight, people } = await findPeople(session, data, width, height)
    grid = { width: gridWidth, height: gridHeight }
    frames.push(people)
    if (frames.length % 25 === 0) process.stdout.write(`\r${clip}: ${frames.length} frames`)
  }
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex')
  const kept = dropBlips(frames)
  const packed = await packOutlines({ fps, ...grid, clip: hash, frames: kept })
  writeFileSync(join(PUBLIC_DIR, clipOutlinesUrl(clip)), packed)
  saveFocus(clip, focusPath(kept, fps))
  const found = kept.filter((people) => people.length > 0).length
  console.log(`\r${clip}: people in ${found} of ${frames.length} frames, ${(packed.length / 1024).toFixed(0)} KB`)
}

const run = async () => {
  const known = videoConfig.allClips.filter((clip) => !isLiveClip(clip))
  const asked = process.argv.slice(2)
  const unknown = asked.filter((clip) => !known.includes(clip))
  if (unknown.length > 0) throw new Error(`Not in the Video picker: ${unknown.join(', ')}`)
  ort.env.wasm.numThreads = availableParallelism()
  ort.env.logLevel = 'error'
  const session = await ort.InferenceSession.create(await readModel(), { executionProviders: ['wasm'], logSeverityLevel: 3 })
  mkdirSync(join(PUBLIC_DIR, 'clip-outlines'), { recursive: true })
  for (const clip of asked.length > 0 ? asked : known) await saveClip(session, clip)
}

run().then(() => process.exit(0), (error) => {
  console.error(error)
  process.exit(1)
})
