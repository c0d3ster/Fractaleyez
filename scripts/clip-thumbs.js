// Makes the Video picker's clip screenshots: a small JPG of each clip in public/ (a frame from 30% in, cropped to 16:9) in
// public/clip-thumbs/, and src/config/clipThumbs.json with each clip's thumbnail and length, so the picker shows both without
// loading any clip. A clip with people in it can also have them cut out of that screenshot, by hand (the mask from the dev server's
// /person-mask-check page), as clip-thumbs/<clip>-people.webp: it is listed when it is there, and needs making again when its clip
// changes. Run `pnpm clip-thumbs` after adding or replacing a clip. Needs ffmpeg and ffprobe on the PATH.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const publicDir = join(root, 'public')
const thumbDir = join(publicDir, 'clip-thumbs')
const manifestPath = join(root, 'src/config/clipThumbs.json')

// Twice the size the picker draws them at, for high-density screens.
const WIDTH = 320
const HEIGHT = 180
const AT = 0.3

// The lighter encodes (galaxy-1080.mp4) stand in for a clip at load time and are never listed, so they get no thumbnail.
const isLightEncode = (file) => /-\d{3,4}\.mp4$/.test(file)

const duration = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim())

mkdirSync(thumbDir, { recursive: true })

const manifest = {}
for (const clip of readdirSync(publicDir).filter((file) => file.endsWith('.mp4') && !isLightEncode(file)).sort()) {
  const source = join(publicDir, clip)
  const seconds = duration(source)
  const thumb = `clip-thumbs/${clip.replace(/\.[^.]+$/, '')}.jpg`
  execFileSync('ffmpeg', [
    '-v', 'error', '-y',
    '-ss', String(seconds * AT), '-i', source,
    '-frames:v', '1',
    '-vf', `scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=increase,crop=${WIDTH}:${HEIGHT}`,
    '-q:v', '5',
    join(publicDir, thumb),
  ])
  const people = thumb.replace(/\.jpg$/, '-people.webp')
  manifest[clip] = { thumb, duration: Math.round(seconds * 10) / 10, ...(existsSync(join(publicDir, people)) && { people }) }
  console.log(`${clip} → ${thumb} (${manifest[clip].duration}s)`)
}

// A screenshot whose clip is gone (removed or renamed) goes too, so the site stops serving it.
const kept = new Set(Object.values(manifest).flatMap(({ thumb, people }) => [thumb, people]).filter(Boolean).map((file) => file.replace('clip-thumbs/', '')))
for (const file of readdirSync(thumbDir).filter((name) => !kept.has(name))) {
  rmSync(join(thumbDir, file))
  console.log(`removed clip-thumbs/${file}`)
}

writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
console.log(`wrote ${manifestPath}`)
