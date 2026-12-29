import { songTimeAt, type PlaybackSegment } from '../player/playbackLog'
import { sortLabels, type Label, type LabelKind } from '../recording/labels'
import type { TimeBounds } from '../recording/labelEdits'

// The labels of an ear check pass: the song played once from start to end, so one offset maps song time onto the session's clock and
// labels added while listening again afterwards land where they would have in the pass.

/** What the ear check labels, in button order. */
export const EAR_CHECK_KINDS = ['buildup', 'buildupEnd', 'drop'] as const satisfies readonly LabelKind[]

export type EarCheckKind = (typeof EAR_CHECK_KINDS)[number]

export const isEarCheckKind = (kind: string | null): kind is EarCheckKind => (EAR_CHECK_KINDS as readonly (string | null)[]).includes(kind)

/** The stretch of the session the song played in, session clock ms. Null if it never played. */
export const passBounds = (segments: readonly PlaybackSegment[], endMs: number): TimeBounds | null => {
  const at = segments.findIndex(({ songMs }) => songMs !== null)
  const play = segments[at]
  return play ? { startMs: play.atMs, endMs: Math.min(endMs, segments[at + 1]?.atMs ?? Infinity) } : null
}

export const labelSongMs = (segments: readonly PlaybackSegment[], { t }: Label): number | null => songTimeAt(segments, t)

/** The labels with one more at a song position, kept inside the pass. */
export const addAtSongMs = (labels: readonly Label[], kind: LabelKind, songMs: number, { startMs, endMs }: TimeBounds): Label[] =>
  sortLabels([...labels, { id: Math.max(0, ...labels.map(({ id }) => id)) + 1, kind, t: Math.min(endMs, startMs + songMs) }])

/** The ids of buildup starts with no end before the next start, and of ends with no start before them. */
export const unpairedBuildups = (labels: readonly Label[]): Set<number> => {
  const unpaired = new Set<number>()
  let openId: number | null = null
  for (const { id, kind } of sortLabels(labels)) {
    if (kind === 'buildup') {
      if (openId !== null) unpaired.add(openId)
      openId = id
    } else if (kind === 'buildupEnd') {
      if (openId === null) unpaired.add(id)
      openId = null
    }
  }
  if (openId !== null) unpaired.add(openId)
  return unpaired
}
