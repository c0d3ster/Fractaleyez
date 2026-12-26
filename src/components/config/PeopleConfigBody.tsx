import React, { useSyncExternalStore } from 'react'
import classNames from 'classnames'
import './EffectChips.css'
import './PeopleConfigBody.css'

import type { AppConfig, PeopleTrail } from '../../config/configDefaults'
import { peopleSourceKind } from '../../visualization/layers/plan'
import { canRunPeopleModel, peopleRegions } from '../../visualization/person-mask'
import { ConfigSectionItems } from './ConfigSectionItems'
import { useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { useInfo, useInfoUpdate } from './info/info'
import { peopleNotice, trailChipText, trailClick } from './peopleEffects'

const selectTrail = (config: AppConfig): AppConfig['people']['trail'] => config.people.trail
const selectIsVideoOn = ({ layers, video }: AppConfig): boolean => peopleSourceKind(layers, video.clips) !== null

const LENGTH_ONLY = ['trailLength'] as const
const TRAIL_SWITCHES = ['trailSilhouette', 'trailMask'] as const

/**
 * The Video layer's People tab: the effects that react to the people in its picture (docs/prd/people-effects.md). A Trail is picked with
 * its chips, one at a time, and its Length slider is dimmed while there is none. Picking one starts the people model like a region does, and
 * its chip shows the download. Where the model cannot run the chips are greyed out and say why in the info strip.
 */
export const PeopleConfigBody = (): React.ReactElement => {
  const info = useInfo()
  const updateInfo = useInfoUpdate()
  const { updateConfigItem } = useConfigContext()
  const trail = useConfigSelector(selectTrail)
  const isVideoOn = useConfigSelector(selectIsVideoOn)
  const regions = useSyncExternalStore(peopleRegions.subscribe, peopleRegions.getState)
  const notice = peopleNotice(regions, canRunPeopleModel(), isVideoOn)
  const picked = trail.value
  const isOff = picked === 'off'

  const describe = (index: number): string =>
    [`${trail.labels[index] ?? ''}: ${trail.optionDescriptions?.[index] ?? ''}`, notice.text].filter(Boolean).join('\n')

  const click = (option: PeopleTrail, index: number): void => {
    const action = trailClick(option, picked, notice)
    if (action === 'retry') peopleRegions.retry()
    if (action === 'pick') updateConfigItem('people', 'trail', option)
    updateInfo(describe(index))
  }

  return (
    <>
      <div className='people-group'>
        <h4 className='people-group__name' id='people-trail-name'>{trail.name}</h4>
        <div className='people-trail' role='group' aria-labelledby='people-trail-name'>
          {trail.options.map((option, index) => {
            const isPicked = option === picked
            const isDisabled = notice.isBlocked && option !== 'off'
            return (
              <button
                key={option}
                type='button'
                className={classNames('effect-chip', { 'effect-chip--on': isPicked })}
                aria-pressed={isPicked}
                aria-disabled={isDisabled}
                data-people-trail={option}
                {...info(describe(index))}
                onClick={() => click(option, index)}
              >
                <span className='effect-chip__label'>{trailChipText(trail.labels[index] ?? option, isPicked, isOff, regions)}</span>
              </button>
            )
          })}
        </div>
      </div>
      <div className={classNames({ 'people-dimmed': isOff || notice.isBlocked })} data-people-length>
        <ConfigSectionItems name='people' only={LENGTH_ONLY} onChange={updateConfigItem} />
        <div className='config-checkbox-row'>
          <ConfigSectionItems name='people' only={TRAIL_SWITCHES} onChange={updateConfigItem} />
        </div>
      </div>
    </>
  )
}
