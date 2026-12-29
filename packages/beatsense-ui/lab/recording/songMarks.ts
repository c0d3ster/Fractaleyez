import type { SongSection } from 'beatsense'

import { SONG_LABEL_KINDS, sortLabels, type Label, type SongLabelKind } from './labels'
import type { SectionRun } from './timeline'

// What one source (your labels, the live tracker, the look-ahead model, the experts) says about a song, in one shape, and how many of
// your marks another source agrees with.

/** Sections over song time, and the moments drops hit. */
export type SongMarks = { runs: readonly SectionRun[]; dropMs: readonly number[] }

/** Two drops line up within this. */
export const DROP_MATCH_MS = 1000
/** Two spans line up when what they share is at least this much of what they cover together. */
export const SPAN_MATCH_SHARE = 0.5

const SECTION_OF: Record<SongLabelKind, SongSection> = {
  intro: 'intro', buildup: 'buildup', turnaround: 'turnaround', drop: 'drop', breakdown: 'break', outro: 'outro',
}

const isSongLabelKind = (kind: Label['kind']): kind is SongLabelKind => (SONG_LABEL_KINDS as readonly Label['kind'][]).includes(kind)

/** Your labels: each section to the next label or section end, the last to `endMs`. */
export const labelMarks = (labels: readonly Label[], endMs: number): SongMarks => {
  const marks = sortLabels(labels).filter(({ kind }) => kind === 'sectionEnd' || isSongLabelKind(kind))
  const runs = marks.flatMap(({ kind, t }, i): SectionRun[] =>
    (isSongLabelKind(kind) ? [{ section: SECTION_OF[kind], startMs: t, endMs: marks[i + 1]?.t ?? endMs }] : []))
  return runMarks(runs)
}

/** Sections whose drops hit where they start (the live tracker's). */
export const runMarks = (runs: readonly SectionRun[]): SongMarks =>
  ({ runs, dropMs: runs.filter(({ section }) => section === 'drop').map(({ startMs }) => startMs) })

type Span = { startMs: number; endMs: number }

/** The stretches in any of `sections`, touching ones joined. */
const spansOf = ({ runs }: SongMarks, sections: readonly SongSection[]): Span[] => {
  const spans: Span[] = []
  runs.filter(({ section }) => sections.includes(section)).sort((a, b) => a.startMs - b.startMs).forEach(({ startMs, endMs }) => {
    const last = spans[spans.length - 1]
    if (last && startMs <= last.endMs) last.endMs = Math.max(last.endMs, endMs)
    else spans.push({ startMs, endMs })
  })
  return spans
}

/** How many of `yours` pair with one of `theirs`, one to one, the closest pairs first. `closeness` is null for a pair too far apart. */
const pairCount = <T>(yours: readonly T[], theirs: readonly T[], closeness: (a: T, b: T) => number | null): number => {
  const pairs = yours.flatMap((a, i) => theirs.flatMap((b, j) => {
    const score = closeness(a, b)
    return score === null ? [] : [{ i, j, score }]
  })).sort((a, b) => b.score - a.score)
  const usedYours = new Set<number>()
  const usedTheirs = new Set<number>()
  pairs.forEach(({ i, j }) => {
    if (usedYours.has(i) || usedTheirs.has(j)) return
    usedYours.add(i)
    usedTheirs.add(j)
  })
  return usedYours.size
}

const dropCloseness = (a: number, b: number): number | null => (Math.abs(a - b) <= DROP_MATCH_MS ? -Math.abs(a - b) : null)

const spanCloseness = (a: Span, b: Span): number | null => {
  const shared = Math.min(a.endMs, b.endMs) - Math.max(a.startMs, b.startMs)
  const covered = Math.max(a.endMs, b.endMs) - Math.min(a.startMs, b.startMs)
  return shared > 0 && shared / covered >= SPAN_MATCH_SHARE ? shared / covered : null
}

export type MarkMatch = { matched: number; yours: number; theirs: number }

export type MarksComparison = { drops: MarkMatch; buildups: MarkMatch; breakdowns: MarkMatch }

/** How another source lines up with your marks. A turnaround counts as part of its buildup, since only you and the live tracker mark it. */
export const compareMarks = (yours: SongMarks, theirs: SongMarks): MarksComparison => {
  const spans = (sections: readonly SongSection[]): MarkMatch => {
    const [a, b] = [spansOf(yours, sections), spansOf(theirs, sections)]
    return { matched: pairCount(a, b, spanCloseness), yours: a.length, theirs: b.length }
  }
  return {
    drops: { matched: pairCount(yours.dropMs, theirs.dropMs, dropCloseness), yours: yours.dropMs.length, theirs: theirs.dropMs.length },
    buildups: spans(['buildup', 'turnaround']),
    breakdowns: spans(['break']),
  }
}
