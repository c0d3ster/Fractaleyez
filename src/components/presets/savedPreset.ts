import type { PresetMeta } from '../config/context/ConfigProvider'

/** What a preset list needs to tell a save from any other change to it. */
type Listed = Pick<PresetMeta, 'id' | 'name' | 'isOwn' | 'updatedAt'>

const keyOf = ({ id, name }: Listed): string => id ?? name

/**
 * The preset the viewer has just saved, read from how their list changed: the one preset of their own that is new, or whose save time
 * moved. Null for the first list, for a change that is not a save (signing in brings many at once, a delete brings none) and when
 * several changed, since then there is no one preset to show.
 */
export const savedPreset = <Preset extends Listed>(before: readonly Preset[] | null, after: readonly Preset[]): Preset | null => {
  if (!before?.length) return null
  const savedAt = new Map(before.map((preset) => [keyOf(preset), preset.updatedAt ?? null]))
  const changed = after.filter((preset) => preset.isOwn && (!savedAt.has(keyOf(preset)) || savedAt.get(keyOf(preset)) !== (preset.updatedAt ?? null)))
  return changed.length === 1 ? changed[0] ?? null : null
}

/** The page of `perPage` that holds the item at `index`. */
export const pageOf = (index: number, perPage: number): number => Math.floor(Math.max(0, index) / Math.max(1, perPage))
