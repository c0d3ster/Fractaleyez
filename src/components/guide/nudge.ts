import type { OnboardingAnswer } from '../../utils/firstVisit'

// When the eye offers the tour to somebody who chose Explore on an earlier visit, kept free of React and the DOM so it can be tested.

export type NudgeVisit = {
  /** The `onboarding` flag. */
  isEnabled: boolean
  /** The answer from an earlier visit; null with none, or with localStorage blocked. */
  answer: OnboardingAnswer | null
  isPresetLink: boolean
}

/** Whether this visit can have the offer at all. */
export const isNudgeVisit = ({ isEnabled, answer, isPresetLink }: NudgeVisit): boolean => isEnabled && answer === 'explore' && !isPresetLink

export type NudgeMoment = {
  isVisualUp: boolean
  /** Undefined until Clerk has loaded. */
  isSignedIn: boolean | undefined
  /** A premium preview is running, or its prompt is up. */
  isPreviewing: boolean
  /** A menu sheet or a modal is open. */
  isDialogOpen: boolean
}

/** Whether the offer can be on screen right now, on a visit that has it. */
export const canNudge = ({ isVisualUp, isSignedIn, isPreviewing, isDialogOpen }: NudgeMoment): boolean =>
  isVisualUp && isSignedIn === false && !isPreviewing && !isDialogOpen
