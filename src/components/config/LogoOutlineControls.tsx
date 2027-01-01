import React, { useEffect, useRef } from 'react'
import classNames from 'classnames'
import './EffectChips.css'
import './PeopleConfigBody.css'

import type { AppConfig, ContoursDirection, LogoConfigSection } from '../../config/configDefaults'
import { isFeatureEnabled } from '../../config/featureFlags'
import { isTypeOn } from '../../config/layerStack'
import { usesOutlines } from '../../visualization/layers/plan'
import { OptionKnobs } from '../upgrade/OptionKnobs'
import { useOptionLock } from '../upgrade/OptionPreviewProvider'
import { ConfigSectionItems } from './ConfigSectionItems'
import { shallowEqual } from './context/configStore'
import { useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { createPulse, whileMotionAllowed } from './effectPulse'
import { useInfo, useInfoUpdate } from './info/info'
import { OUTLINE_KEYS, OutlineKey, outlineOwners } from './peopleEffects'

type Picked = Pick<LogoConfigSection, OutlineKey | 'contoursDirection'>

const selectPicked = ({ logo: { contours, contoursDirection, shockwave, glow, disperse } }: AppConfig): Picked => ({ contours, contoursDirection, shockwave, glow, disperse })
const selectIsLogoOn = ({ layers }: AppConfig): boolean => isTypeOn(layers, 'logo')
const REACH_ONLY = ['reach'] as const

/** Whether the logo's Motion tab has the outline effects: with the `peopleEffects` flag, or in a look that has one of them on. */
export const showsLogoOutlines = (flagOn: boolean, logo: Pick<LogoConfigSection, OutlineKey>): boolean => flagOn || usesOutlines(logo)

/** Which of the logo's outline controls have something to act on: the Out / In switch with Contours or Shockwave on (dimmed without), and the Reach with any of the four (not there without). */
export const logoOutlineShown = (logo: Pick<LogoConfigSection, OutlineKey>): { direction: boolean; reach: boolean } => ({
  direction: logo.contours.value || logo.shockwave.value,
  reach: usesOutlines(logo),
})

/** What holds the logo's Outline Reach, here or on the phone's one slider: it locks while only effects the plan doesn't include read it. */
export const LogoReachKnobs = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const owner = useConfigSelector(({ logo }) => outlineOwners(logo).reach)
  const name = useConfigSelector(({ logo }) => (owner ? logo[owner].name : ''))
  return <OptionKnobs group='logoOutline' option={owner} name={name}>{children}</OptionKnobs>
}

/**
 * The outline effects around the logo's shape, on its Motion tab: the people's four (Contours, Shockwave, Glow, Disperse) as chips that
 * combine and flash on a beat while they are on. The Out / In switch is a small pill at the end of the group's name, and the Reach takes
 * no room until an effect is on. They are locked by plan like the people's.
 * `withReach` is off where the Reach is drawn elsewhere (the mobile page's one slider).
 */
export const LogoOutlineControls = ({ withReach = true }: { withReach?: boolean }): React.ReactElement | null => {
  const info = useInfo()
  const updateInfo = useInfoUpdate()
  const { updateConfigItem } = useConfigContext()
  const logo = useConfigSelector(selectPicked, shallowEqual)
  const isLogoOn = useConfigSelector(selectIsLogoOn)
  const lock = useOptionLock('logoOutline')
  const chips = useRef<Partial<Record<OutlineKey, HTMLButtonElement | null>>>({})
  const group = useRef<HTMLDivElement>(null)
  const flash = useRef(createPulse())
  // The flash reads the latest switches from here, so a beat never has to wait for a render.
  const latest = useRef(logo)

  useEffect(() => {
    latest.current = logo
  })

  useEffect(() => {
    // The beats are the main window's, also when this is drawn in the pop-out. The motion preference is that of the window drawing this.
    const main: Window = window.opener ?? window
    const view = group.current?.ownerDocument.defaultView ?? window
    return whileMotionAllowed(view.matchMedia('(prefers-reduced-motion: reduce)'), () => main.subscribeBeat?.(() => {
      OUTLINE_KEYS.filter((key) => latest.current[key].value).forEach((key) => {
        const chip = chips.current[key]
        if (chip) flash.current(chip)
      })
    }))
  }, [])

  if (!showsLogoOutlines(isFeatureEnabled('peopleEffects'), logo)) return null
  const { contoursDirection } = logo
  const shown = logoOutlineShown(logo)
  const owner = outlineOwners(logo).direction
  const describe = (key: OutlineKey): string => lock.describe(key, `${logo[key].name}: ${logo[key].description ?? ''}`)
  const describeDirection = (index: number): string => `${contoursDirection.labels[index] ?? ''}: ${contoursDirection.optionDescriptions?.[index] ?? ''}`

  const clickChip = (key: OutlineKey): void => {
    lock.pick({
      option: key,
      name: logo[key].name,
      combines: true,
      isOn: (config) => config.logo[key].value,
      apply: () => updateConfigItem('logo', key, !window.config.logo[key].value),
      hasLayer: isLogoOn,
    })
    updateInfo(describe(key))
  }

  const clickDirection = (option: ContoursDirection, index: number): void => {
    updateConfigItem('logo', 'contoursDirection', option)
    updateInfo(describeDirection(index))
  }

  return (
    <div className='people-group' data-logo-outlines>
      <div className='people-group__head'>
        <h4 className='people-group__name' id='logo-outline-name'>Outline</h4>
        <OptionKnobs group='logoOutline' option={owner} name={owner ? logo[owner].name : ''}>
          <div
            className={classNames('people-switch people-switch--inline', { 'people-dimmed': !shown.direction })}
            role='group'
            aria-label={`Contours and Shockwave ${contoursDirection.name.toLowerCase()}`}
            data-logo-direction
          >
            {contoursDirection.options.map((option, index) => {
              const isPicked = option === contoursDirection.value
              return (
                <button
                  key={option}
                  type='button'
                  className={classNames('people-switch__option', { 'people-switch__option--on': isPicked })}
                  aria-pressed={isPicked}
                  data-logo-direction-option={option}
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
      <div ref={group} className='people-chips people-chips--four people-chips--long' role='group' aria-labelledby='logo-outline-name' {...lock.pickerProps}>
        {OUTLINE_KEYS.map((key) => {
          const isOn = logo[key].value
          return (
            <button
              key={key}
              ref={(element) => { chips.current[key] = element }}
              type='button'
              className={classNames('effect-chip', { 'effect-chip--on': isOn }, lock.lockClass(key))}
              aria-pressed={isOn}
              data-logo-outline={key}
              {...info(describe(key))}
              onClick={() => clickChip(key)}
            >
              <span className='effect-chip__label'>{logo[key].name}</span>
              {lock.mark(key)}
            </button>
          )
        })}
      </div>
      {withReach && shown.reach && (
        <div data-logo-reach>
          <LogoReachKnobs><ConfigSectionItems name='logo' only={REACH_ONLY} onChange={updateConfigItem} /></LogoReachKnobs>
        </div>
      )}
    </div>
  )
}
