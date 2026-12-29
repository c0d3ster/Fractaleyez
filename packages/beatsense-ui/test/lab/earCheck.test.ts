import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { saveSession } from '../../lab/earcheck/earCheckPlugin'
import { addAtSongMs, labelSongMs, passBounds, sectionAt, sectionEndMs } from '../../lab/earcheck/passLabels'
import type { PlaybackSegment } from '../../lab/player/playbackLog'

const SEGMENTS: PlaybackSegment[] = [
  { atMs: 500, songMs: null, loop: null },
  { atMs: 1030, songMs: 0, loop: null },
  { atMs: 61030, songMs: null, loop: null },
]

describe('ear check labels', () => {
  it('puts a label added afterwards where the pass would have, inside the song', () => {
    const bounds = passBounds(SEGMENTS, 61200)!
    expect(bounds).toEqual({ startMs: 1030, endMs: 61030 })
    const labels = addAtSongMs([{ id: 4, kind: 'drop', t: 31030 }], 'buildup', 20000, bounds)
    expect(labels).toEqual([{ id: 5, kind: 'buildup', t: 21030 }, { id: 4, kind: 'drop', t: 31030 }])
    expect(labelSongMs(SEGMENTS, labels[0]!)).toBe(20000)
    expect(addAtSongMs([], 'drop', 99999, bounds)[0]!.t).toBe(61030)
  })

  it('ends the running section when its own key is pressed again', () => {
    const bounds = { startMs: 0, endMs: 9000 }
    const labels = addAtSongMs(addAtSongMs(addAtSongMs([], 'intro', 0, bounds), 'intro', 3000, bounds), 'intro', 6000, bounds)
    expect(labels.map(({ kind }) => kind)).toEqual(['intro', 'sectionEnd', 'intro'])
    expect([2000, 4000, 7000].map((t) => sectionAt(labels, t))).toEqual(['intro', null, 'intro'])
  })

  it('ends a section at the next label, and the last one with the pass', () => {
    const bounds = { startMs: 0, endMs: 9000 }
    const labels = addAtSongMs([{ id: 1, kind: 'drop', t: 5000 }], 'buildup', 2000, bounds)
    expect(labels.map((_, i) => sectionEndMs(labels, i, bounds))).toEqual([5000, 9000])
  })
})

describe('saveSession', () => {
  let folder = ''
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'ear-check-'))
  })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  it('replaces an edit and keeps the file of an earlier pass', () => {
    saveSession(folder, '7', Buffer.from('1'), true, 1)
    saveSession(folder, '7', Buffer.from('2'), false, 2)
    saveSession(folder, '7', Buffer.from('3'), true, 3)
    expect(readFileSync(join(folder, '7.json'), 'utf8')).toBe('3')
    expect(readdirSync(join(folder, 'replaced'))).toEqual(['7-3.json'])
    expect(readFileSync(join(folder, 'replaced', '7-3.json'), 'utf8')).toBe('2')
  })
})
