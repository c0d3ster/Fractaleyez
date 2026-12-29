// Shared with server/ (which compiles it on its own), so this file stays pure and imports nothing.
/** The form a preset name is saved in: trimmed, with every run of whitespace collapsed to one space. */
export const normalizePresetName = (name) => name.trim().replace(/\s+/g, ' ');
/**
 * Human-readable label: camelCase → words; does not add spaces before capitals that already follow a space.
 * After a digit only a capital that starts a word is split off, so `area51Dive` splits and `3D` or `4K` stays whole.
 */
export const toLabel = (name) => normalizePresetName(name)
    .replace(/([a-z])(?=[A-Z])|(\d)(?=[A-Z][a-z])/g, '$& ')
    .replace(/^./, c => c.toUpperCase());
export const isNameConflict = (value) => typeof value === 'object' && value !== null && 'code' in value && value.code === 'name_conflict';
