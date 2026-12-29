import { describe, expect, it } from 'vitest'

import { canNudge, isNudgeVisit, type NudgeMoment, type NudgeVisit } from './nudge'

describe('isNudgeVisit', () => {
  const visit = (changes: Partial<NudgeVisit> = {}): boolean => isNudgeVisit({ isEnabled: true, answer: 'explore', isPresetLink: false, ...changes })

  it('is a later visit of somebody who chose Explore', () => {
    expect(visit()).toBe(true)
  })

  it.each([null, 'tour', 'declined', 'account'] as const)('is not one after the answer %s', (answer) => {
    expect(visit({ answer })).toBe(false)
  })

  it('is not one on a preset link, or with the flag off', () => {
    expect(visit({ isPresetLink: true })).toBe(false)
    expect(visit({ isEnabled: false })).toBe(false)
  })
})

describe('canNudge', () => {
  const moment = (changes: Partial<NudgeMoment> = {}): boolean =>
    canNudge({ isVisualUp: true, isSignedIn: false, isPreviewing: false, isDialogOpen: false, ...changes })

  it('shows to a guest once the visual is up', () => {
    expect(moment()).toBe(true)
    expect(moment({ isVisualUp: false })).toBe(false)
  })

  it('waits until it is known that nobody is signed in', () => {
    expect(moment({ isSignedIn: undefined })).toBe(false)
    expect(moment({ isSignedIn: true })).toBe(false)
  })

  it('never shows over a premium preview, a sheet or a modal', () => {
    expect(moment({ isPreviewing: true })).toBe(false)
    expect(moment({ isDialogOpen: true })).toBe(false)
  })
})
