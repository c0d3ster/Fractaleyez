import { lazy } from 'react'

/** Fetches the guide's chunk ahead of mounting it. Rejects when it can't be had, which EyeGuide itself would throw while rendering. */
export const loadEyeGuide = (): Promise<{ default: typeof import('./EyeGuide').EyeGuide }> =>
  import(/* webpackChunkName: "eye-guide" */ './EyeGuide').then((module) => ({ default: module.EyeGuide }))

/** The tour's guide, in a chunk of its own: only a visitor on the landing or the tour (or offered it) loads it. Mount it inside a Suspense. */
export const EyeGuide = lazy(loadEyeGuide)
