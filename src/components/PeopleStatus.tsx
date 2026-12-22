import React, { useSyncExternalStore } from 'react'
import classNames from 'classnames'
import './PeopleStatus.css'

import { peopleRegions } from '../visualization/person-mask'
import { peopleStatusText } from './peopleStatusText'

/**
 * The camera-on indicator of the people regions, with the model's download beside it. It sits over the visual by itself, so it shows with
 * the sidebar or the phone's dock hidden. While the expanded config window is open it shows there instead, never over the visual. What went
 * wrong shows for a few seconds; the region button keeps it.
 */
export const PeopleStatus = (): React.ReactElement | null => {
  const state = useSyncExternalStore(peopleRegions.subscribe, peopleRegions.getState)
  const text = peopleStatusText(state)
  if (!text) return null
  return (
    <div key={state.phase} className={classNames('people-status', { 'people-status--failed': state.phase === 'failed' })} data-phase={state.phase}>
      {state.usesCamera && <span className='people-status__dot' aria-hidden='true' />}
      {text}
      {/* Read out once per change, without every percent of the download. */}
      <span className='people-status__spoken' role='status'>{peopleStatusText({ ...state, percent: 0 })?.replace(', 0%', '')}</span>
    </div>
  )
}
