import { lazy } from 'react'

/** The tour's guide, in a chunk of its own: only a visitor on the tour (or offered it) loads it. Mount it inside a Suspense. */
export const EyeGuide = lazy(() => import(/* webpackChunkName: "eye-guide" */ './EyeGuide').then((module) => ({ default: module.EyeGuide })))

export type { EyeGuideHandle } from './EyeGuide'
export type { Count, SpeechBubbleProps } from './SpeechBubble'
