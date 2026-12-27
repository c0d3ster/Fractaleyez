import React from 'react'
import { useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { useInfo } from './info/info'
import './AutoSwitch.css'

type AutoSwitchProps = {
  caption?: string
  /** A small round A beside the section's reset button, in the sidebar and the expanded view. */
  small?: boolean
}

/**
 * The Effects area's Auto switch: a small A in the Effects header, and on the mobile Effects tab a pill at the bottom. It is `config.auto.effects`, so a preset saves it and loading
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
        {...info('Auto: the kaleidoscope follows the song, building in a buildup, landing on the drop and clearing in a break. Green outlines show what it changes; touching the kaleidoscope turns Auto off.')}
      >
        {small ? 'A' : 'Auto'}
        {caption && <span className='auto-switch-caption'>{caption}</span>}
      </button>
    </div>
  )
}
