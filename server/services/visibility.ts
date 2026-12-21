import type { PackOrigin } from '../models/Pack.js'

/** What a public check may read. Presets and packs have no visibility field yet, so nothing reads it so far. */
export type VisibilityFields = {
  userId?: string
  isPublic?: boolean
}

/**
 * Whether a preset or pack is public. Always false until presets and packs get a visibility setting: everything a user owns
 * is private today. Account deletion keeps public content (owned by DELETED_USER_ID) and deletes private content. When visibility
 * lands, change this and the `findVisibleTo` queries of PresetRepository and PackRepository, which decide what a viewer is sent.
 */
export const isPublic: (content: VisibilityFields) => boolean = () => false

/** Built-in packs reach everyone, and so do the presets they list. Packs stored before `origin` existed were all the owner's. */
export const isBuiltInPack = ({ origin }: { origin?: PackOrigin }): boolean => (origin ?? 'builtIn') === 'builtIn'
