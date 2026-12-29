import { songTimeAt, type PlaybackSegment } from '../player/playbackLog'
import { labelKindFor, openSection, sortLabels, type Label, type SongLabelKind } from '../recording/labels'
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

/** The section running at session time `t`. */
export const sectionAt = (labels: readonly Label[], t: number): SongLabelKind | null => openSection(labels.filter((label) => label.t <= t))

/** The labels after a section's key is pressed at a song position: one more label, as it would be in the pass, and kept inside it. */
export const addAtSongMs = (labels: readonly Label[], section: SongLabelKind, songMs: number, { startMs, endMs }: TimeBounds): Label[] => {
  const t = Math.min(endMs, startMs + songMs)
  const kind = labelKindFor(section, labels.filter((label) => label.t <= t))
  return sortLabels([...labels, { id: Math.max(0, ...labels.map(({ id }) => id)) + 1, kind, t }])
}

/** When a section ends: at the next label, or with the pass for the last one. `labels` is time-sorted, as the page keeps them. */
export const sectionEndMs = (labels: readonly Label[], index: number, { endMs }: TimeBounds): number => labels[index + 1]?.t ?? endMs
