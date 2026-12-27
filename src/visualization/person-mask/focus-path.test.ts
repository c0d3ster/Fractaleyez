import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import clipFocus from '../../config/clipFocus.json'
import { clipOutlinesUrl, isLiveClip, videoConfig } from '../../config/video.config'
import { focusAt } from '../layers/clip-focus'
import { FOCUS_RATE, focusPath } from './focus-path'
import type { PersonShape } from './masks'
import { unpackOutlines } from './outline-file'

const FPS = 25
const person = (middle: number, size = 0.2): PersonShape => ({ box: [middle - size / 2, 0, middle + size / 2, size], cells: { data: new Uint8Array(0), width: 0, height: 0 } })

describe('focusPath', () => {
  it('follows the largest person without jumping, and waits where they were while nobody is there', () => {
    const frames = Array.from({ length: 250 }, (_, i) => (i >= 125 && i < 150 ? [] : [person(0.9, 0.05), person(i < 125 ? 0.3 : 0.6)]))
    const path = focusPath(frames, FPS) ?? []
    expect(path).toHaveLength(10 * FOCUS_RATE + 1)
    expect([path[0], path.at(-1)]).toEqual([expect.closeTo(0.3), expect.closeTo(0.6)])
    expect(Math.max(...path.slice(1).map((at, i) => Math.abs(at - (path[i] ?? 0))))).toBeLessThan(0.03)
  })

  it('has none for a clip with nobody in it', () => {
    expect(focusPath([[], []], FPS)).toBeNull()
  })
})

describe('the saved paths', () => {
  it('are those of the saved outlines (or run pnpm clip-outlines)', async () => {
    const paths = await Promise.all(videoConfig.allClips.filter((clip) => !isLiveClip(clip)).map(async (clip) => {
      const { at, frameCount, fps } = await unpackOutlines(new Uint8Array(readFileSync(join(process.cwd(), 'public', clipOutlinesUrl(clip) ?? ''))))
      return [clip, focusPath(Array.from({ length: frameCount }, (_, i) => at(i / fps).people), fps)] as const
    }))
    const found = paths.filter(([, path]) => path !== null)
    expect(Object.keys(clipFocus)).toEqual(found.map(([clip]) => clip))
    found.forEach(([clip, path]) => path?.forEach((middle, i) => expect(focusAt(clip, i / FOCUS_RATE)).toBeCloseTo(middle, 3)))
  }, 30_000)

  it('go on smoothly in between, and hold at both ends', () => {
    const [a, b] = [focusAt('shuffling.mp4', 1), focusAt('shuffling.mp4', 1.1)]
    expect(focusAt('shuffling.mp4', 1.05)).toBeCloseTo(((a ?? 0) + (b ?? 0)) / 2)
    expect(focusAt('shuffling.mp4', 999)).toBe(clipFocus['shuffling.mp4'].path.at(-1))
    expect(focusAt('earth.mp4', 1)).toBeNull()
  })
})
