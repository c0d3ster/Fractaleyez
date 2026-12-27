import React, { useEffect, useRef, useSyncExternalStore } from 'react'
import classNames from 'classnames'
import './EffectChips.css'
import './PeopleConfigBody.css'

import type { AppConfig, ContoursDirection, PeopleConfigSection, PeopleTrail } from '../../config/configDefaults'
import { isTypeOn } from '../../config/layerStack'
import { peopleSourceKind } from '../../visualization/layers/plan'
import { canShowPeople, peopleRegions } from '../../visualization/person-mask'
import { ConfigSectionItems } from './ConfigSectionItems'
import { shallowEqual } from './context/configStore'
import { useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { createPulse, whileMotionAllowed } from './effectPulse'
import { useInfo, useInfoUpdate } from './info/info'
import { FOLLOW_KEYS, FollowKey, followChipText, followClick, followDimmed, OUTLINE_KEYS, OutlineKey, outlineChipText, outlineClick, peopleDimmed, peopleNotice, pulsingOutlines, trailChipText, trailClick } from './peopleEffects'

type Picked = Pick<PeopleConfigSection, 'trail' | 'contours' | 'contoursDirection' | 'shockwave' | 'glow' | 'disperse' | 'thirdEye' | 'tunnel' | 'lean'>

// What the chips and switches draw. The sliders read their own values (ConfigSectionItems), so moving one does not draw these again.
const selectPicked = ({ people: { trail, contours, contoursDirection, shockwave, glow, disperse, thirdEye, tunnel, lean } }: AppConfig): Picked => ({ trail, contours, contoursDirection, shockwave, glow, disperse, thirdEye, tunnel, lean })
const selectCanShow = ({ video }: AppConfig): boolean => canShowPeople(video.clips)
const selectIsVideoOn = ({ layers, video }: AppConfig): boolean => peopleSourceKind(layers, video.clips) !== null
// The layers the Follow effects act on. Booleans, so a change of opacity or order does not draw the tab again.
const selectIsOrbitOn = ({ layers }: AppConfig): boolean => isTypeOn(layers, 'orbit')
const selectIsLogoOn = ({ layers }: AppConfig): boolean => isTypeOn(layers, 'logo')
const selectIsFractalOn = ({ layers }: AppConfig): boolean => isTypeOn(layers, 'fractal')

const LENGTH_ONLY = ['trailLength'] as const
const TRAIL_SWITCHES = ['trailSilhouette', 'trailMask'] as const
const REACH_ONLY = ['reach'] as const

/**
 * The Video layer's People tab: the effects that react to the people in its picture (docs/prd/people-effects.md). A Trail is picked with
 * its chips, one at a time. The Outline chips are switches that combine, and flash on a beat while they are on, like the chips in
 * Effects. The Follow chips are switches too: the Third eye, Tunnel and Lean follow the head of the largest person. A slider, switch or Follow chip with
 * nothing to act on is dimmed, not hidden. Switching an effect on starts the people model like a region
 * does, and its chip shows the download. Where the model cannot run the chips are greyed out and say why in the info strip.
 */
export const PeopleConfigBody = (): React.ReactElement => {
  const info = useInfo()
  const updateInfo = useInfoUpdate()
  const { updateConfigItem } = useConfigContext()
  const people = useConfigSelector(selectPicked, shallowEqual)
  const isVideoOn = useConfigSelector(selectIsVideoOn)
  const regions = useSyncExternalStore(peopleRegions.subscribe, peopleRegions.getState)
  const canShow = useConfigSelector(selectCanShow)
  const notice = peopleNotice(regions, canShow, isVideoOn)
  const { trail, contoursDirection } = people
  const picked = trail.value
  const isOff = picked === 'off'
  const dimmed = peopleDimmed(people, notice)
  const isOrbitOn = useConfigSelector(selectIsOrbitOn)
  const isFractalOn = useConfigSelector(selectIsFractalOn)
  const isLogoOn = useConfigSelector(selectIsLogoOn)
  const followDim = followDimmed({ logo: isLogoOn, orbit: isOrbitOn, fractal: isFractalOn }, notice)
  const outlineChips = useRef<Partial<Record<OutlineKey, HTMLButtonElement | null>>>({})
  const outlineGroup = useRef<HTMLDivElement>(null)
  const flash = useRef(createPulse())
  // The flash reads the latest switches from here, so a beat never has to wait for a render.
  const latest = useRef({ people, notice })

  useEffect(() => {
    latest.current = { people, notice }
  })

  useEffect(() => {
    // The beats are the main window's, also when this is drawn in the pop-out. The motion preference is that of the window drawing this.
    const main: Window = window.opener ?? window
    const view = outlineGroup.current?.ownerDocument.defaultView ?? window
    return whileMotionAllowed(view.matchMedia('(prefers-reduced-motion: reduce)'), () => main.subscribeBeat?.(() => {
      pulsingOutlines(latest.current.people, latest.current.notice).forEach((key) => {
        const chip = outlineChips.current[key]
        if (chip) flash.current(chip)
      })
    }))
  }, [])

  const withNotice = (text: string): string => [text, notice.text].filter(Boolean).join('\n')
  const describeTrail = (index: number): string => withNotice(`${trail.labels[index] ?? ''}: ${trail.optionDescriptions?.[index] ?? ''}`)
  const describeOutline = (key: OutlineKey): string => withNotice(`${people[key].name}: ${people[key].description ?? ''}`)
  const describeFollow = (key: FollowKey): string => withNotice(`${people[key].name}: ${people[key].description ?? ''}`)
  const describeDirection = (index: number): string => withNotice(`${contoursDirection.labels[index] ?? ''}: ${contoursDirection.optionDescriptions?.[index] ?? ''}`)

  const clickTrail = (option: PeopleTrail, index: number): void => {
    const action = trailClick(option, picked, notice)
    if (action === 'retry') peopleRegions.retry()
    if (action === 'pick') updateConfigItem('people', 'trail', option)
    updateInfo(describeTrail(index))
  }

  const clickOutline = (key: OutlineKey): void => {
    const action = outlineClick(people[key].value, notice)
    if (action === 'retry') peopleRegions.retry()
    if (action !== 'none') updateConfigItem('people', key, !people[key].value)
    updateInfo(describeOutline(key))
  }

  const clickFollow = (key: FollowKey): void => {
    const isOn = people[key].value
    const action = followClick(isOn, notice)
    if (action === 'retry') peopleRegions.retry()
    if (action === 'toggle' || (action === 'retry' && !isOn)) updateConfigItem('people', key, !isOn)
    updateInfo(describeFollow(key))
  }

  const clickDirection = (option: ContoursDirection, index: number): void => {
    if (!notice.isBlocked && option !== contoursDirection.value) updateConfigItem('people', 'contoursDirection', option)
    updateInfo(describeDirection(index))
  }

  return (
    <>
      <div className='people-group'>
        <h4 className='people-group__name' id='people-trail-name'>{trail.name}</h4>
        <div className='people-chips people-chips--four' role='group' aria-labelledby='people-trail-name'>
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
                {...info(describeTrail(index))}
                onClick={() => clickTrail(option, index)}
              >
                <span className='effect-chip__label'>{trailChipText(trail.labels[index] ?? option, isPicked, isOff, regions)}</span>
              </button>
            )
          })}
        </div>
      </div>
      <div className={classNames({ 'people-dimmed': dimmed.length })} data-people-length>
        <ConfigSectionItems name='people' only={LENGTH_ONLY} onChange={updateConfigItem} />
        <div className='config-checkbox-row'>
          <ConfigSectionItems name='people' only={TRAIL_SWITCHES} onChange={updateConfigItem} />
        </div>
      </div>
      <div className='people-group'>
        <div className='people-group__head'>
          <h4 className='people-group__name' id='people-outline-name'>Outline</h4>
          <div
            className={classNames('people-switch people-switch--inline', { 'people-dimmed': dimmed.direction })}
            role='group'
            aria-label={`Contours and Shockwave ${contoursDirection.name.toLowerCase()}`}
            data-people-direction
          >
            {contoursDirection.options.map((option, index) => {
              const isPicked = option === contoursDirection.value
              return (
                <button
                  key={option}
                  type='button'
                  className={classNames('people-switch__option', { 'people-switch__option--on': isPicked })}
                  aria-pressed={isPicked}
                  aria-disabled={notice.isBlocked}
                  data-people-direction-option={option}
                  {...info(describeDirection(index))}
                  onClick={() => clickDirection(option, index)}
                >
                  {contoursDirection.labels[index] ?? option}
                </button>
              )
            })}
          </div>
        </div>
        <div ref={outlineGroup} className='people-chips people-chips--four people-chips--long' role='group' aria-labelledby='people-outline-name'>
          {OUTLINE_KEYS.map((key) => {
            const isOn = people[key].value
            return (
              <button
                key={key}
                ref={(element) => { outlineChips.current[key] = element }}
                type='button'
                className={classNames('effect-chip', { 'effect-chip--on': isOn })}
                aria-pressed={isOn}
                aria-disabled={notice.isBlocked && !isOn}
                data-people-outline={key}
                {...info(describeOutline(key))}
                onClick={() => clickOutline(key)}
              >
                <span className='effect-chip__label'>{outlineChipText(people[key].name, isOn, regions)}</span>
              </button>
            )
          })}
        </div>
      </div>
      <div className={classNames({ 'people-dimmed': dimmed.reach })} data-people-reach>
        <ConfigSectionItems name='people' only={REACH_ONLY} onChange={updateConfigItem} />
      </div>
      <div className='people-group'>
        <h4 className='people-group__name' id='people-follow-name'>Follow</h4>
        <div className='people-chips people-chips--three' role='group' aria-labelledby='people-follow-name'>
          {FOLLOW_KEYS.map((key) => {
            const isOn = people[key].value
            return (
              <button
                key={key}
                type='button'
                className={classNames('effect-chip', { 'effect-chip--on': isOn, 'people-dimmed': followDim[key] })}
                aria-pressed={isOn}
                aria-disabled={notice.isBlocked && !isOn}
                data-people-follow={key}
                {...info(describeFollow(key))}
                onClick={() => clickFollow(key)}
              >
                <span className='effect-chip__label'>{followChipText(people[key].name, isOn, regions)}</span>
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}
