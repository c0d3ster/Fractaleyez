import React, { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { tour } from '../../tour'
import { pendingPreset } from '../../utils/pendingPreset'
import { type TourSave } from '../config/context/usePendingPreset'
import { useConfigContext } from '../config/context/ConfigProvider'
import { usePreviewLocked } from '../presets/previewLock'
import { useUpgrade } from '../upgrade/UpgradeProvider'
import type { EyeGuideHandle } from './EyeGuide'
import { EyeGuide, loadEyeGuide } from './lazyEyeGuide'
import { SaveForm } from './SaveForm'
import type { SpeechBubbleProps } from './SpeechBubble'
import { useDialogOpen } from './useDialogOpen'
import { THIRD_EYE_REASON } from './useSaveStep'
import { useShowSavedPreset } from './useShowSavedPreset'
import { useVisualUp } from './useVisualUp'
import './TourNudge.css'

/** On, or on its parting line, closing or bow out, which have the eye. */
const hasTourUp = (): boolean => ['active', 'skipped', 'closing', 'bowOut'].includes(tour.getSnapshot().status)

const wakeUp = (guide: EyeGuideHandle | null): void => guide?.awaken()

const bubbleOf = ({ result, save, discard, putOff }: TourSave, name: string): SpeechBubbleProps => {
  const line = 'Save the visual you made on the tour?'
  if (result?.status === 'nameTaken') {
    return {
      line,
      form: <SaveForm initialName={name} saveLabel='Save' leaveLabel='Discard' isSaving={false} problem={result.message} onSave={(next) => void save(next)} onLeave={discard} />,
    }
  }
  const problem = result && 'message' in result ? result.message : undefined
  return {
    line,
    hint: problem,
    primary: { label: 'Save', onClick: () => void save() },
    secondary: problem === undefined ? undefined : { label: 'Later', onClick: putOff },
    skipLabel: 'Discard',
    onSkip: discard,
  }
}

const Offer = ({ name }: { name: string }): React.ReactElement | null => {
  const { tourSave } = useConfigContext()
  const isVisualUp = useVisualUp()
  const isPreviewing = usePreviewLocked()
  const isDialogOpen = useDialogOpen()
  const [isLoaded, setIsLoaded] = useState(false)
  const isWanted = isVisualUp && !isPreviewing && !isDialogOpen

  useEffect(() => {
    if (!isWanted || isLoaded) return
    loadEyeGuide().then(() => setIsLoaded(true), (error: unknown) => console.error('The eye guide could not load:', error))
  }, [isWanted, isLoaded])

  if (!isWanted || !isLoaded) return null
  return (
    <div className='tour-nudge'>
      <Suspense fallback={null}>
        <EyeGuide ref={wakeUp} bubble={bubbleOf(tourSave, name)} />
      </Suspense>
    </div>
  )
}

/**
 * The look from a tour whose sign-up was given up, or whose save failed, offered to whoever is signed in. It also answers for every save of
 * one: a plan that refuses it opens the upgrade prompt, and the plans show once a visitor who asked for them has an account.
 */
export const PendingPresetOffer = (): React.ReactElement | null => {
  const { isSignedIn, tourSave: { result, isSaving, isPutOff } } = useConfigContext()
  const { requestUpgrade } = useUpgrade()
  const pending = useSyncExternalStore(pendingPreset.subscribe, pendingPreset.read)
  const hasTour = useSyncExternalStore(tour.subscribe, hasTourUp)

  useShowSavedPreset()

  const answered = useRef(result)
  useEffect(() => {
    // The plans wait for the bow out, which a save sets off. Each result is answered once, also when a later tour ends.
    if (result === answered.current || (result?.status === 'saved' && hasTour)) return
    answered.current = result
    if (result?.status === 'upgrade') requestUpgrade(result.message, 'tour')
    else if (result?.status === 'saved' && result.pending.wantsPlans) requestUpgrade(THIRD_EYE_REASON, 'tour')
  }, [result, hasTour, requestUpgrade])

  if (!isSignedIn || !pending || hasTour || isSaving || isPutOff) return null
  return <Offer key={pending.keptAt} name={pending.name} />
}
