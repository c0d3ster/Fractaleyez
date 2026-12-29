import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { readResults, saveSession, sessionStatus, songIds } from '../../lab/queue/songQueuePlugin'
import { nextToDo, parseMarks } from '../../lab/queue/songQueueApi'
import { compareMarks, labelMarks } from '../../lab/recording/songMarks'
import { labelKindFor, type Label } from '../../lab/recording/labels'

describe('saveSession', () => {
  let folder = ''
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'song-queue-'))
  })
  afterEach(() => rmSync(folder, { recursive: true, force: true }))

  const text = (session: object): string => JSON.stringify({ format: 'beatsense-lab-session', frames: [], labels: [], ...session })
  const saved = (): unknown => JSON.parse(readFileSync(join(folder, '7.json'), 'utf8'))

  it('keeps the labels made by ear when a later save has none', () => {
    saveSession(folder, '7', text({ earLabels: [1] }))
    saveSession(folder, '7', text({ labels: [2] }))
    expect(saved()).toMatchObject({ labels: [2], earLabels: [1] })
  })

  it('refuses what is not a session, leaving the one there', () => {
    saveSession(folder, '7', text({ labels: [1] }))
    ;['null', '{}', '[]'].forEach((bad) => expect(() => saveSession(folder, '7', bad)).toThrow())
    expect(() => saveSession(folder, '7', 'not json')).toThrow()
    expect(saved()).toMatchObject({ labels: [1] })
    expect(readdirSync(folder)).toEqual(['7.json'])
  })
})

it('reads the results of one song, as marks on song time', () => {
  const folder = mkdtempSync(join(tmpdir(), 'song-queue-'))
  const path = join(folder, 'labels.json')
  const lookahead = { drop: [12.5], build_start: [4], build_end: [12], break_start: [], break_end: [] }
  writeFileSync(path, JSON.stringify({ 7: { lookahead } }))
  expect(readResults(path, '7')).toEqual({ lookahead, realtime: null, expert: null })
  expect(readResults(undefined, '7')).toEqual({ lookahead: null, realtime: null, expert: null })
  expect(parseMarks(lookahead)).toEqual({ runs: [{ section: 'buildup', startMs: 4000, endMs: 12000 }], dropMs: [12500] })
  rmSync(folder, { recursive: true, force: true })
})

it('counts how your labels line up with another source', () => {
  const kinds = [['intro', 0], ['buildup', 10000], ['turnaround', 18000], ['drop', 20000], ['sectionEnd', 30000], ['breakdown', 40000], ['drop', 50000]] as const
  const yours = labelMarks(kinds.map(([kind, t], id) => ({ id, kind, t })), 60000)
  expect(yours.dropMs).toEqual([20000, 50000])
  const theirs = parseMarks({ drop: [20.6, 20.9, 55], build_start: [12], build_end: [20], break_start: [30], break_end: [41] })!
  expect(compareMarks(yours, theirs)).toEqual({
    drops: { matched: 1, yours: 2, theirs: 3 },
    buildups: { matched: 1, yours: 1, theirs: 1 },
    breakdowns: { matched: 0, yours: 1, theirs: 1 },
  })
})

it('goes to the next song still to do, wrapping round', () => {
  const songs = [false, true, false].map((done, i) => ({ id: String(i), status: 'new' as const, done }))
  expect([nextToDo(songs, -1), nextToDo(songs, 0), nextToDo(songs, 2)]).toEqual([0, 2, 0])
  expect(nextToDo(songs.slice(0, 1), 0)).toBe(-1)
})

it('lists a folder of audio by file name, and tells a skipped song from one with no drops', () => {
  const folder = mkdtempSync(join(tmpdir(), 'song-queue-'))
  const files = ['b song.flac', 'A - Song.mp3', 'cover.jpg']
  files.forEach((file) => writeFileSync(join(folder, file), ''))
  expect(songIds({ name: 'Mine', audio: folder, sessions: folder })).toEqual(['A - Song.mp3', 'b song.flac'])
  const path = join(folder, 's.json')
  expect(sessionStatus(path)).toBe('new')
  const said = [{ labels: [] }, { labels: [], noDrops: true }, { labels: [{ id: 1, kind: 'intro', t: 0 }] }].map((session, i) => {
    writeFileSync(join(folder, `${i}.json`), JSON.stringify(session))
    return sessionStatus(join(folder, `${i}.json`))
  })
  expect(said).toEqual(['skipped', 'noDrops', 'labelled'])
  rmSync(folder, { recursive: true, force: true })
})

it('ends the running section with its own key', () => {
  const labels: Label[] = []
  ;(['intro', 'intro', 'buildup', 'drop', 'kick', 'drop'] as const).forEach((action, i) => labels.push({ id: i, kind: labelKindFor(action, labels), t: i }))
  expect(labels.map(({ kind }) => kind)).toEqual(['intro', 'sectionEnd', 'buildup', 'drop', 'kick', 'sectionEnd'])
})
