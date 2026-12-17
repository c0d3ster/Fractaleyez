import React from 'react'
import { useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { useInfo } from './info/info'
import './AutoSwitch.css'

type AutoSwitchProps = {
  caption?: string
  /** The expanded view: a small round A, beside the section's reset button. */
  small?: boolean
}

/**
 * The Effects area's Auto switch, centered at the bottom of the Effects card. It is `config.auto.effects`, so a preset saves it and loading
 * one sets it. Effects is the only Auto area so far; the root switch over all areas (`setAllAuto`) gets its own control once there are two.
 * A `caption` after the name says what it does (the mobile Effects tab, where there is no hover text).
 */
export const AutoSwitch = ({ caption, small = false }: AutoSwitchProps): React.ReactElement => {
  const info = useInfo()
  const { updateConfigItem } = useConfigContext()
  const on = useConfigSelector((config) => config.auto.effects.value)
  return (
    <div className={`auto-switch${small ? ' auto-switch--small' : ''}`}>
      <button
        type='button'
        className={`auto-switch-button${on ? ' auto-switch-button--on' : ''}`}
        aria-label={small ? 'Auto' : undefined}
        aria-pressed={on}
        onClick={() => updateConfigItem('auto', 'effects', !on)}
        {...info('Auto mode. While it is on, the kaleidoscope follows the song: mirrors build up through a buildup (stepping up as the snare roll goes quarters, eighths, sixteenths, when there is one; the Beat HUD shows the note value it hears), land big on a drop and settle, and go away in a groove or a break, switching on the beat. The green outlines in the config show what Auto is doing, and your settings stay as they are. It turns itself off when you change the kaleidoscope, and your settings come back. A preset saves whether it is on. Click to turn it on again.')}
      >
        {small ? 'A' : 'Auto'}
        {caption && <span className='auto-switch-caption'>{caption}</span>}
      </button>
    </div>
  )
}
