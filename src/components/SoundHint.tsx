import React, { useSyncExternalStore } from 'react'

import { soundHint } from '../audioanalysis/sound-hint'
import { useMenuOpen } from './mobile/menuBus'
import { useMobileShell } from '../utils/useMobileShell'

const hintText = (hint: 'tap' | 'blocked', verb: 'Tap' | 'Click'): string => hint === 'tap'
  ? `${verb} to start sound`
  : `Microphone blocked. ${verb} the lock or tune icon by the address bar, allow the microphone, then ${verb.toLowerCase()} here.`

// Inline, because the global `button` rules (App.css, base.css) are unlayered and win over Tailwind's layered utilities: as classes, the
// padding, radius and font would be theirs. The text keeps the look of the earlier info line (a dark pill, white medium text); the root
// font size is 10px, so these are its computed values.
const TEXT_STYLE: React.CSSProperties = {
  pointerEvents: 'auto',
  padding: '6.25px 12.5px',
  borderRadius: 9999,
  border: 'none',
  background: 'rgba(0, 0, 0, 0.7)',
  color: '#fff',
  fontSize: 10,
  fontWeight: 500,
  lineHeight: 1.375,
  boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -4px rgba(0, 0, 0, 0.1)',
  backdropFilter: 'blur(8px)',
  WebkitBackdropFilter: 'blur(8px)',
  touchAction: 'manipulation',
}

const ICON_STYLE: React.CSSProperties = {
  position: 'fixed',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 44,
  height: 44,
  padding: 0,
  borderRadius: '50%',
  background: 'rgba(0, 0, 0, 0.6)',
  border: '1.5px solid #3A3A3A',
  color: '#EDEDED',
  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.4)',
  touchAction: 'manipulation',
  WebkitTapHighlightColor: 'transparent',
}

// Mobile: only while a sheet (the menu or the account sheet) is open, just above its top edge on the left (the sheet is
// `min(374px, 60dvh)` plus the bottom safe area, BottomSheet.css), above the sheet's layer (950). Desktop: the bottom-right corner.
const ICON_STYLE_MOBILE: React.CSSProperties = {
  ...ICON_STYLE,
  zIndex: 960,
  left: 'max(16px, env(safe-area-inset-left, 0px))',
  bottom: 'calc(min(374px, 60dvh) + env(safe-area-inset-bottom, 0px) + 12px)',
}
const ICON_STYLE_DESKTOP: React.CSSProperties = { ...ICON_STYLE, zIndex: 860, right: 24, bottom: 24 }

const MuteIcon = (): React.ReactElement => (
  <svg width='20' height='20' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
    <path d='M11 5 6 9H3v6h3l5 4V5z' fill='currentColor' />
    <line x1='16' y1='9' x2='22' y2='15' />
    <line x1='22' y1='9' x2='16' y2='15' />
  </svg>
)

// Shown while there is no sound: the hint's text near the top for a few seconds, then a mute icon that stays until the sound runs (on
// mobile, only while a sheet is open). A press on either asks for the microphone again inside the click (see createSoundPrompt and
// AudioLifecycle.retry). `data-sound-hint` keeps the mobile shell's wake tap from swallowing a press on them (useShellChrome).
export const SoundHint = (): React.ReactElement | null => {
  const { hint, mode } = useSyncExternalStore(soundHint.subscribe, soundHint.get)
  const mobileShell = useMobileShell()
  const sheetOpen = useMenuOpen()
  if (!hint || !mode) return null
  const text = hintText(hint, mobileShell ? 'Tap' : 'Click')
  if (mode === 'icon') {
    if (mobileShell && !sheetOpen) return null
    return (
      <button
        type='button'
        data-sound-hint='icon'
        aria-label={text}
        title={text}
        onClick={soundHint.press}
        style={mobileShell ? ICON_STYLE_MOBILE : ICON_STYLE_DESKTOP}>
        <MuteIcon />
      </button>
    )
  }
  return (
    <div
      role='status'
      className='pointer-events-none fixed inset-x-0 z-[860] flex justify-center px-4 text-center'
      style={{ top: 'calc(env(safe-area-inset-top, 0px) + 76px)' }}>
      <button type='button' data-sound-hint='text' onClick={soundHint.press} style={TEXT_STYLE}>
        {text}
      </button>
    </div>
  )
}
