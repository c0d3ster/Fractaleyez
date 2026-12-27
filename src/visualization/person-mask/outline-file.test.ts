import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import clipThumbs from '../../config/clipThumbs.json'
import { clipOutlinesUrl, clipUrl, isLiveClip, videoConfig } from '../../config/video.config'
import type { PersonShape } from './masks'
import { dropBlips, OutlineFrames, packOutlines, STEP, unpackOutlines } from './outline-file'

const [WIDTH, HEIGHT] = [5, 4]

const person = (seed: number): PersonShape => ({
  box: [0.1 * seed, 0.2, 0.5, 1],
  cells: { width: WIDTH, height: HEIGHT, data: Uint8Array.from({ length: WIDTH * HEIGHT }, (_, i) => (i * 53 * seed) % 256) },
})
const pack = (frames: OutlineFrames['frames'], fps = 25): Promise<Uint8Array<ArrayBuffer>> => packOutlines({ fps, width: WIDTH, height: HEIGHT, clip: 'abc', frames })

describe('outline files', () => {
  it('gives every person back in the frame they were in, within a step', async () => {
    const [one, two, three] = [person(1), person(2), person(3)]
    const outlines = await unpackOutlines(await pack([[one], [], [two, three]]))
    expect([outlines.frameCount, outlines.clip, outlines.isEmpty]).toEqual([3, 'abc', false])
    expect(outlines.at(0.04).people).toEqual([])
    const { people, mask } = outlines.at(0.08)
    expect(people).toHaveLength(2)
    people.forEach(({ box, cells }, i) => {
      const from = [two, three][i]
      box.forEach((side, at) => expect(side).toBeCloseTo(from?.box[at] ?? NaN, 4))
      cells.data.forEach((value, at) => expect(Math.abs(value - (from?.cells.data[at] ?? NaN))).toBeLessThan(STEP))
    })
    expect([...mask.data]).toEqual([...mask.data].map((_, i) => Math.max(...people.map(({ cells }) => cells.data[i] ?? 0))))
  })

  it('keeps which side of the outline a value is on', async () => {
    const data = Uint8Array.from({ length: WIDTH * HEIGHT }, (_, i) => 118 + i)
    const { people: [found] } = (await unpackOutlines(await pack([[{ ...person(1), cells: { width: WIDTH, height: HEIGHT, data } }]]))).at(0)
    expect([...(found?.cells.data ?? [])].map((value) => value >= 128)).toEqual([...data].map((value) => value >= 128))
  })

  it('finds the frame of a time that is a hair early, in between, or outside the clip', async () => {
    const outlines = await unpackOutlines(await pack([[], [person(1)], [person(1), person(2)]], 30000 / 1001))
    const count = (seconds: number): number => outlines.at(seconds).people.length
    expect([0.033366, 0.0333667, 0.05, 0.066733].map(count)).toEqual([1, 1, 1, 2])
    expect([-1, 0, 99].map(count)).toEqual([0, 0, 2])
  })

  it('refuses a file that is something else or cut short', async () => {
    await expect(unpackOutlines(new Uint8Array([1, 2, 3]))).rejects.toThrow()
  })
})

describe('dropBlips', () => {
  const at = (left: number): PersonShape => ({ ...person(1), box: [left, 0.2, left + 0.2, 0.9] })
  const reflection: PersonShape = { ...person(2), box: [0.5, 0.4, 0.54, 0.5] }

  it('leaves out who shows for a moment, and keeps who stays, moves or comes in', () => {
    const walker = Array.from({ length: 60 }, (_, i) => at(0.2 + i * 0.006))
    const frames = walker.map((shape, i) => [shape, ...(i > 20 && i < 26 ? [reflection] : []), ...(i >= 40 ? [at(0)] : [])])
    const kept = dropBlips(frames)
    expect(kept.every((people, i) => people[0] === walker[i])).toBe(true)
    expect(kept.flat()).not.toContain(reflection)
    expect(kept.slice(40).every((people) => people.length === 2)).toBe(true)
  })
})

describe('the outlines of the built-in clips', () => {
  const publicDir = join(process.cwd(), 'public')
  const clips = videoConfig.allClips.filter((clip) => !isLiveClip(clip))

  it.each(clips)('%s has outlines for every frame, made from the clip as it is now (or run pnpm clip-outlines)', async (clip) => {
    const url = clipOutlinesUrl(clip)
    if (!url) throw new Error('none saved')
    const outlines = await unpackOutlines(new Uint8Array(readFileSync(join(publicDir, url))))
    expect(outlines.clip).toBe(createHash('sha256').update(readFileSync(join(publicDir, clipUrl(clip, false)))).digest('hex'))
    const seconds = Object.entries(clipThumbs).find(([name]) => name === clip)?.[1].duration ?? 0
    expect(outlines.frameCount / seconds).toBeGreaterThan(20)
  })

  it('has no file left over from a clip that is gone', () => {
    const dir = join(publicDir, 'clip-outlines')
    expect(existsSync(dir)).toBe(true)
    expect(readdirSync(dir).map((file) => `/clip-outlines/${file}`).sort()).toEqual(clips.map(clipOutlinesUrl).sort())
  })
})
