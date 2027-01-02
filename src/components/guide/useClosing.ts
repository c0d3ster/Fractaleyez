import { useEffect, useState } from 'react'
import { useClerk } from '@clerk/clerk-react'

import { tour, type TourSnapshot } from '../../tour'
import { isSigningUp, pendingPreset } from '../../utils/pendingPreset'
import { useConfigContext } from '../config/context/ConfigProvider'
import { previewLock } from '../presets/previewLock'
import { presetSpotlight } from '../presets/presetSpotlight'
import { useUpgrade } from '../upgrade/UpgradeProvider'
import { CLOSING_STEPS, type ClosingStop, closingStops, goodbyeLine } from './closing'
import type { SpeechBubbleProps } from './SpeechBubble'
import type { PlacedStep } from './useStepPlace'
import { DEFAULT_NAME, THIRD_EYE_REASON } from './useSaveStep'

export type Closing = {
  /** What the eye points at. Null between stops and while a sign-up's save is on its way. */
  place: PlacedStep | null
  /** The bubble's buttons, or the whole of it while saving. */
  bubble: Partial<SpeechBubbleProps>
  goodbye: string
}

/** The end of the tour, up to the bow out: where the saved look is, and where the account and its plans are. Each stop waits for the visitor. */
export const useClosing = ({ status, run, isSaved }: TourSnapshot, isUp: boolean): Closing => {
  const clerk = useClerk()
  const { requestUpgrade } = useUpgrade()
  const { isSignedIn, entitlements, tourSave } = useConfigContext()
  const { result, isSaving } = tourSave
  const isOn = status === 'closing'
  const hasAllOptions = entitlements?.features.allOptions ?? null

  // A sign-up from here saves the look, which starts the stops over.
  const key = `${run}-${isSaved}`
  const [passed, setPassed] = useState({ key, count: 0 })
  const count = passed.key === key ? passed.count : 0
  const pass = (): void => setPassed({ key, count: count + 1 })

  const pending = isOn && isSignedIn ? pendingPreset.read() : null
  const isWaiting = isSaving || (pending !== null && isSigningUp(pending) && result === null)
  const saved = result?.status === 'saved' ? result : null
  const stops = closingStops({ isSaved, isSignedIn, hasAllOptions, wantsPlans: saved?.pending.wantsPlans === true })
  // The saved one is shown while it is still being loaded.
  const stop: ClosingStop | null = isOn && isUp && (isSaved || !isWaiting) ? stops[count] ?? null : null

  const isOver = isOn && isUp && !isWaiting && stop === null
  useEffect(() => {
    if (isOver) tour.finishClosing()
  }, [isOver])

  const savedId = stop === 'preset' ? saved?.saved.id : undefined
  useEffect(() => {
    if (savedId === undefined) return undefined
    presetSpotlight.show(savedId)
    return presetSpotlight.clear
  }, [savedId])

  // A sign-up that was given up: the look stays kept, and the eye offers it at the next sign-in instead of saving it unasked.
  useEffect(() => {
    if (!isOn) return undefined
    return () => {
      const left = pendingPreset.read()
      if (left?.signUpAt !== undefined) pendingPreset.update(left.keptAt, { signUpAt: undefined, bowsOut: undefined })
    }
  }, [isOn, run])

  const signUp = async (): Promise<void> => {
    if (!previewLock.isLocked()) await tourSave.keep(pendingPreset.read()?.name ?? DEFAULT_NAME, { isSigningUp: true })
    clerk.openSignUp()
  }
  const buttons: Record<ClosingStop, Partial<SpeechBubbleProps>> = {
    preset: { primary: { label: count + 1 < stops.length ? 'Next' : 'Got it', onClick: pass } },
    plans: { primary: { label: 'See plans', onClick: () => requestUpgrade(THIRD_EYE_REASON, 'tour') }, skipLabel: 'Done', onSkip: pass },
    signUp: { primary: { label: 'Create account', onClick: () => void signUp() }, skipLabel: 'Later', onSkip: pass },
  }

  return {
    place: stop && { status: 'active', step: CLOSING_STEPS[stop], beat: 0, run },
    bubble: stop ? buttons[stop] : { line: isWaiting ? 'Saving your visual...' : goodbyeLine(hasAllOptions), hint: undefined },
    goodbye: goodbyeLine(hasAllOptions),
  }
}
