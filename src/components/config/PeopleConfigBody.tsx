import React, { useEffect, useRef, useSyncExternalStore } from 'react'
import classNames from 'classnames'
import './EffectChips.css'
import './PeopleConfigBody.css'

import type { AppConfig, ContoursDirection, PeopleConfigSection, PeopleTrail } from '../../config/configDefaults'
import { isTypeOn } from '../../config/layerStack'
import { peopleSourceKind } from '../../visualization/layers/plan'
import { canShowPeople, peopleRegions } from '../../visualization/person-mask'
import { OptionKnobs } from '../upgrade/OptionKnobs'
import { type OptionLock, useOptionLock } from '../upgrade/OptionPreviewProvider'
import { ConfigSectionItems } from './ConfigSectionItems'
import { shallowEqual } from './context/configStore'
import { useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { createPulse, whileMotionAllowed } from './effectPulse'
import { useInfo, useInfoUpdate } from './info/info'
import { FOLLOW_KEYS, FollowKey, followChipText, followClick, followDimmed, OUTLINE_KEYS, OutlineKey, outlineChipText, outlineClick, outlineOwners, peopleDimmed, peopleNotice, pulsingOutlines, trailChipText, trailClick } from './peopleEffects'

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

/** What a preview of an effect waits for. A model or a camera that failed gets another try first, so it never ends on an old failure. */
const whenShown = (): Promise<boolean> => {
  peopleRegions.retry()
  return peopleRegions.whenShown()
}

/**
 * The Video layer's People tab: the effects that react to the people in its picture (docs/prd/people-effects.md). A Trail is picked with
 * its chips, one at a time. The Outline chips are switches that combine, and flash on a beat while they are on, like the chips in
 * Effects. The Follow chips are switches too: the Third eye, Tunnel and Lean follow the head of the largest person. A slider, switch or Follow chip with
 * nothing to act on is dimmed, not hidden. Switching an effect on starts the people model like a region
 * does, and its chip shows the download. Where the model cannot run the chips are greyed out and say why in the info strip.
 * The effects the plan doesn't include have the rainbow outline and preview like a premium Type, and so lock their own controls.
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
  const trailLock = useOptionLock('peopleTrail')
  const outlineLock = useOptionLock('peopleOutline')
  const followLock = useOptionLock('peopleFollow')
  const owners = outlineOwners(people)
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
  // While the effects cannot show there is no preview to offer, and the reason is what matters.
  const describeOption = ({ describe }: OptionLock, option: string, text: string): string => (notice.text ? withNotice(text) : describe(option, text))
  const trailName = (option: PeopleTrail): string => trail.labels[trail.options.indexOf(option)] ?? option
  const describeTrail = (option: PeopleTrail): string => describeOption(trailLock, option, `${trailName(option)}: ${trail.optionDescriptions?.[trail.options.indexOf(option)] ?? ''}`)
  const describeOutline = (key: OutlineKey): string => describeOption(outlineLock, key, `${people[key].name}: ${people[key].description ?? ''}`)
  const describeFollow = (key: FollowKey): string => describeOption(followLock, key, `${people[key].name}: ${people[key].description ?? ''}`)
  const describeDirection = (index: number): string => withNotice(`${contoursDirection.labels[index] ?? ''}: ${contoursDirection.optionDescriptions?.[index] ?? ''}`)

  const clickTrail = (option: PeopleTrail): void => {
    const action = trailClick(option, picked, notice)
    if (action === 'retry') peopleRegions.retry()
    if (action === 'pick') {
      trailLock.pick({
        option,
        name: trailName(option),
        isOn: (config) => config.people.trail.value === option,
        apply: () => updateConfigItem('people', 'trail', option),
        whenShown,
        hasLayer: isVideoOn,
      })
    }
    updateInfo(describeTrail(option))
  }

  const switchEffect = (lock: OptionLock, key: OutlineKey | FollowKey, hasLayer: boolean): void => lock.pick({
    option: key,
    name: people[key].name,
    combines: true,
    isOn: (config) => config.people[key].value,
    apply: () => updateConfigItem('people', key, !window.config.people[key].value),
    whenShown,
    hasLayer,
  })

  const clickOutline = (key: OutlineKey): void => {
    const action = outlineClick(people[key].value, notice)
    if (action === 'retry') peopleRegions.retry()
    if (action !== 'none') switchEffect(outlineLock, key, isVideoOn)
    updateInfo(describeOutline(key))
  }

  const clickFollow = (key: FollowKey): void => {
    const isOn = people[key].value
    const action = followClick(isOn, notice)
    if (action === 'retry') peopleRegions.retry()
    if (action === 'toggle' || (action === 'retry' && !isOn)) switchEffect(followLock, key, isVideoOn && !followDim[key])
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
        <div className='people-chips people-chips--four' role='group' aria-labelledby='people-trail-name' {...trailLock.pickerProps}>
          {trail.options.map((option) => {
            const isPicked = option === picked
            const isDisabled = notice.isBlocked && option !== 'off'
            return (
              <button
                key={option}
                type='button'
                className={classNames('effect-chip', { 'effect-chip--on': isPicked }, trailLock.lockClass(option))}
                aria-pressed={isPicked}
                aria-disabled={isDisabled}
                data-people-trail={option}
                {...info(describeTrail(option))}
                onClick={() => clickTrail(option)}
              >
                <span className='effect-chip__label'>{trailChipText(trailName(option), isPicked, isOff, regions)}</span>
                {trailLock.mark(option)}
              </button>
            )
          })}
        </div>
      </div>
      <div className={classNames({ 'people-dimmed': dimmed.length })} data-people-length>
        <OptionKnobs group='peopleTrail' option={picked} name={trailName(picked)}>
          <ConfigSectionItems name='people' only={LENGTH_ONLY} onChange={updateConfigItem} />
          <div className='config-checkbox-row'>
            <ConfigSectionItems name='people' only={TRAIL_SWITCHES} onChange={updateConfigItem} />
          </div>
        </OptionKnobs>
      </div>
      <div className='people-group'>
        <div className='people-group__head'>
          <h4 className='people-group__name' id='people-outline-name'>Outline</h4>
          <OptionKnobs group='peopleOutline' option={owners.direction} name={owners.direction ? people[owners.direction].name : ''}>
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
          </OptionKnobs>
        </div>
        <div ref={outlineGroup} className='people-chips people-chips--four people-chips--long' role='group' aria-labelledby='people-outline-name' {...outlineLock.pickerProps}>
          {OUTLINE_KEYS.map((key) => {
            const isOn = people[key].value
            return (
              <button
                key={key}
                ref={(element) => { outlineChips.current[key] = element }}
                type='button'
                className={classNames('effect-chip', { 'effect-chip--on': isOn }, outlineLock.lockClass(key))}
                aria-pressed={isOn}
                aria-disabled={notice.isBlocked && !isOn}
                data-people-outline={key}
                {...info(describeOutline(key))}
                onClick={() => clickOutline(key)}
              >
                <span className='effect-chip__label'>{outlineChipText(people[key].name, isOn, regions)}</span>
                {outlineLock.mark(key)}
              </button>
            )
          })}
        </div>
      </div>
      <div className={classNames({ 'people-dimmed': dimmed.reach })} data-people-reach>
        <OptionKnobs group='peopleOutline' option={owners.reach} name={owners.reach ? people[owners.reach].name : ''}>
          <ConfigSectionItems name='people' only={REACH_ONLY} onChange={updateConfigItem} />
        </OptionKnobs>
      </div>
      <div className='people-group'>
        <h4 className='people-group__name' id='people-follow-name'>Follow</h4>
        <div className='people-chips people-chips--three' role='group' aria-labelledby='people-follow-name' {...followLock.pickerProps}>
          {FOLLOW_KEYS.map((key) => {
            const isOn = people[key].value
            return (
              <button
                key={key}
                type='button'
                className={classNames('effect-chip', { 'effect-chip--on': isOn, 'people-dimmed': followDim[key] }, followLock.lockClass(key))}
                aria-pressed={isOn}
                aria-disabled={notice.isBlocked && !isOn}
                data-people-follow={key}
                {...info(describeFollow(key))}
                onClick={() => clickFollow(key)}
              >
                <span className='effect-chip__label'>{followChipText(people[key].name, isOn, regions)}</span>
                {followLock.mark(key)}
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}
