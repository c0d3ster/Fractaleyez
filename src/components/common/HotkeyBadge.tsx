import React from 'react'
import './HotkeyBadge.css'

import { useMobileShell } from '../../utils/useMobileShell'
import { useConfigContext } from '../config/context/ConfigProvider'

type HotkeyBadgeProps = {
  hotkey: string
  /** Sits on the top-left corner of the positioned button around it instead of in the text. */
  corner?: boolean
}

/** A hotkey's keycap. Nothing on a phone, which has no keys, and hidden from screen readers so it stays out of the button's name. */
export const HotkeyBadge = ({ hotkey, corner = false }: HotkeyBadgeProps): React.ReactElement | null => {
  const mobile = useMobileShell()
  // The effect and preset keys show only with Show hotkeys on (Settings); the layers' keys always do.
  const { userSettings } = useConfigContext()
  if (mobile || (corner && userSettings?.showHotkeys !== true)) return null
  return (
    <span className={`hotkey-badge${corner ? ' hotkey-badge--corner' : ''}`} aria-hidden='true'>
      <span className='hotkey-badge__key'>{hotkey}</span>
    </span>
  )
}
