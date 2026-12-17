// Shared with server/ (which compiles it on its own), so this file stays pure and imports nothing.

/** The form a preset name is saved in: trimmed, with every run of whitespace collapsed to one space. */
export const normalizePresetName = (name: string): string => name.trim().replace(/\s+/g, ' ')

/** Human-readable label: camelCase → words; does not add spaces before capitals that already follow a space. */
export const toLabel = (name: string): string =>
  normalizePresetName(name)
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/^./, c => c.toUpperCase())

/** The body of a save refused because its label matches another visible preset's (server/services/NameConflictError.ts). */
export type NameConflict = { error: string; code: 'name_conflict' }

export const isNameConflict = (value: unknown): value is NameConflict =>
  typeof value === 'object' && value !== null && 'code' in value && value.code === 'name_conflict'
