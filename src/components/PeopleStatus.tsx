import React, { useEffect, useState, useSyncExternalStore } from 'react'
import classNames from 'classnames'
import './PeopleStatus.css'

import { peopleRegions, type RegionsState } from '../visualization/person-mask'
import { peopleStatusText } from './peopleStatusText'

/**
 * The state, or for the few seconds a failure shows (PeopleStatus.css) that failure, when nothing uses the people any more by then: an effect
 * that was only being previewed goes off the moment it turns out it can't show.
 */
const useLastingFailure = (state: RegionsState): { shown: RegionsState; forget: () => void } => {
  const [failure, setFailure] = useState<RegionsState | null>(null)
  useEffect(() => {
    if (state.phase === 'failed') setFailure(state)
    else if (state.phase !== 'off') setFailure(null)
  }, [state])
  const isOver = state.phase === 'off' && !state.usesCamera
  return { shown: isOver && failure ? failure : state, forget: () => setFailure(null) }
}

/**
 * The camera-on indicator of the people regions, with the model's download beside it. It sits over the visual by itself, so it shows with
 * the sidebar or the phone's dock hidden. While the expanded config window is open it shows there instead, never over the visual. What went
 * wrong shows for a few seconds; the region button keeps it.
 */
export const PeopleStatus = (): React.ReactElement | null => {
  const state = useSyncExternalStore(peopleRegions.subscribe, peopleRegions.getState)
  const { shown, forget } = useLastingFailure(state)
  const text = peopleStatusText(shown)
  if (!text) return null
  const isFailed = shown.phase === 'failed'
  return (
    <div key={shown.phase} className={classNames('people-status', { 'people-status--failed': isFailed })} data-phase={shown.phase} onAnimationEnd={forget}>
      {shown.usesCamera && <span className='people-status__dot' aria-hidden='true' />}
      {text}
      {/* Read out once per change, without every percent of the download. */}
      <span className='people-status__spoken' role='status'>{peopleStatusText({ ...shown, percent: 0 })?.replace(', 0%', '')}</span>
    </div>
  )
}
