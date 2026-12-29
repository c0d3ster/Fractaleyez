import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { saveSession } from '../../lab/earcheck/earCheckPlugin'
import { addAtSongMs, isEarCheckKind, labelSongMs, passBounds, unpairedBuildups } from '../../lab/earcheck/passLabels'
import type { PlaybackSegment } from '../../lab/player/playbackLog'
import type { Label } from '../../lab/recording/labels'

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

  it('finds buildups with no end or no start', () => {
    const kinds: Label['kind'][] = ['buildupEnd', 'buildup', 'buildup', 'buildupEnd', 'drop', 'buildup']
    expect([...unpairedBuildups(kinds.map((kind, i) => ({ id: i, kind, t: i })))]).toEqual([0, 1, 5])
  })

  it('takes only the drop and buildup keys', () => {
    expect([isEarCheckKind('drop'), isEarCheckKind('buildupEnd'), isEarCheckKind('kick'), isEarCheckKind(null)]).toEqual([true, true, false, false])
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
