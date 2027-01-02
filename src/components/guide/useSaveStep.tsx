import React, { useEffect, useRef, useState } from 'react'
import { useClerk } from '@clerk/clerk-react'

import { lookBack, tour, type TourSnapshot } from '../../tour'
import { pendingPreset } from '../../utils/pendingPreset'
import { toLabel } from '../../utils/presetLabel'
import { useMobileShell } from '../../utils/useMobileShell'
import { useConfigContext } from '../config/context/ConfigProvider'
import { BottomSheet } from '../mobile/BottomSheet'
import { closeMenu, setMenuOpen, subscribeOpenAccount, subscribeOpenMenu } from '../mobile/menuBus'
import { freeName } from '../presets/freeName'
import { previewLock, previewLockMessage } from '../presets/previewLock'
import { useUpgrade } from '../upgrade/UpgradeProvider'
import { SaveForm } from './SaveForm'
import { isRetry, oneAtATime } from './saveStepRules'
import type { SpeechBubbleProps } from './SpeechBubble'

export const DEFAULT_NAME = 'My visual'
export const THIRD_EYE_REASON = 'Lucid and Third Eye keep every Type and effect open, ready to tweak and save.'

export type SaveStep = {
  bubble: Partial<SpeechBubbleProps>
  /** Beside the guide on a phone. */
  sheet: React.ReactElement | null
}

/** Step 10: the form in the eye's bubble, or in a bottom sheet on a phone. Null on any other step. */
export const useSaveStep = ({ status, step, run }: TourSnapshot): SaveStep | null => {
  const isPhone = useMobileShell()
  const clerk = useClerk()
  const { isSignedIn, presets, tourSave } = useConfigContext()
  const { requestUpgrade } = useUpgrade()
  const isHere = status === 'active' && step.id === 'save'
  const [isSheetOpen, setIsSheetOpen] = useState(true)
  const isSheetUp = isHere && isPhone && isSheetOpen
  // From the press on: `tourSave.isSaving` only starts once the look is kept.
  const [isBusy, setIsBusy] = useState(false)
  const [guard] = useState(() => oneAtATime(setIsBusy))
  /** The tour's run that kept the pending look, so a later one reads its own. */
  const keptRun = useRef<number | null>(null)

  useEffect(() => {
    if (!isHere) return undefined
    setIsSheetOpen(true)
    // Left without an account, the look stays kept and the eye offers it at the next sign-in, instead of saving it unasked.
    return () => {
      const pending = pendingPreset.read()
      if (pending?.signUpAt !== undefined) pendingPreset.update(pending.keptAt, { signUpAt: undefined, wantsPlans: undefined, bowsOut: undefined })
    }
  }, [isHere, run])

  // Pauses the gestures like the other sheets, and gives way to them.
  useEffect(() => {
    if (!isSheetUp) return undefined
    setMenuOpen(true, 'save')
    const close = (): void => setIsSheetOpen(false)
    const stops = [subscribeOpenMenu(close), subscribeOpenAccount(close)]
    return () => {
      setMenuOpen(false, 'save')
      stops.forEach((stop) => stop())
    }
  }, [isSheetUp])

  if (!isHere) return null

  const isBlocked = (): boolean => {
    if (!previewLock.isLocked()) return false
    requestUpgrade(previewLockMessage(), 'preview lock')
    return true
  }
  const keep = async (name: string, options: { isSigningUp: boolean; wantsPlans?: boolean }): Promise<void> => {
    await tourSave.keep(name, options)
    keptRun.current = run
  }
  const save = (name: string): Promise<void> => guard(async () => {
    if (isBlocked()) return
    if (isSignedIn && keptRun.current === run && isRetry(tourSave.result) && pendingPreset.read()) {
      await tourSave.save(name)
      return
    }
    await keep(name, { isSigningUp: !isSignedIn })
    if (isSignedIn) await tourSave.save()
    else clerk.openSignUp()
  })
  const showPlans = (name: string): Promise<void> => guard(async () => {
    if (isBlocked()) return
    await keep(name, { isSigningUp: !isSignedIn, wantsPlans: !isSignedIn })
    if (isSignedIn) requestUpgrade(THIRD_EYE_REASON, 'tour')
    else clerk.openSignIn()
  })
  const leave = (name: string): void => {
    if (isSignedIn) {
      tourSave.putOff()
      // Not saved, so their own look comes back, as on a skip.
      lookBack.ask()
    } else if (!previewLock.isLocked()) {
      // The eye offers it once they have an account.
      void keep(name, { isSigningUp: false })
    }
    tour.next()
  }

  const { result, isSaving } = tourSave
  const isTaken = presets.some(({ name }) => toLabel(name) === DEFAULT_NAME)
  const initialName = isTaken ? freeName(DEFAULT_NAME, presets) : DEFAULT_NAME
  const form = (
    <SaveForm
      key={run}
      initialName={initialName}
      saveLabel={isSignedIn ? 'Save' : 'Create account and save'}
      leaveLabel='Not now'
      isSaving={isSaving || isBusy}
      problem={result && 'message' in result ? result.message : undefined}
      onSave={(name) => void save(name)}
      onLeave={leave}
      onThirdEye={(name) => void showPlans(name)}
    />
  )
  if (!isPhone) return { bubble: { primary: undefined, onSkip: undefined, form }, sheet: null }

  const reopen = (): void => {
    closeMenu()
    setIsSheetOpen(true)
  }
  return {
    bubble: isSheetOpen
      ? { primary: undefined, onSkip: undefined }
      : { primary: { label: 'Save it', onClick: reopen }, skipLabel: 'Not now', onSkip: () => leave(initialName) },
    sheet: (
      <BottomSheet open={isSheetOpen} onClose={() => setIsSheetOpen(false)} label='Save your visual' head={<span className='save-sheet__title'>Save your visual</span>} className='save-sheet'>
        {form}
      </BottomSheet>
    ),
  }
}
