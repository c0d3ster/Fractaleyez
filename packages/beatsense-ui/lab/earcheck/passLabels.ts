import { songTimeAt, type PlaybackSegment } from '../player/playbackLog'
import { sortLabels, type Label, type LabelKind } from '../recording/labels'
import type { TimeBounds } from '../recording/labelEdits'

// The labels of an ear check pass: the song played once from start to end, so one offset maps song time onto the session's clock and
// labels added while listening again afterwards land where they would have in the pass.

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

/** When a section ends: at the next label, or with the pass for the last one. `labels` is time-sorted, as the page keeps them. */
export const sectionEndMs = (labels: readonly Label[], index: number, { endMs }: TimeBounds): number => labels[index + 1]?.t ?? endMs
