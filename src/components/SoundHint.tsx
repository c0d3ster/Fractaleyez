import React, { useSyncExternalStore } from 'react'

import { soundHint } from '../audioanalysis/sound-hint'
import { useMobileShell } from '../utils/useMobileShell'

const hintText = (hint: 'tap' | 'blocked', verb: 'Tap' | 'Click'): string => hint === 'tap'
  ? `${verb} to start sound`
  : `Sound is blocked. Allow the microphone in your browser settings, then ${verb.toLowerCase()} here.`

// Mobile: above the bottom bar's two rows on the left (the account badge is top-right, the gesture readouts use the top). Desktop: the
// bottom-right corner, clear of the sidebar and the top bar.
const ICON_STYLE_MOBILE: React.CSSProperties = {
  left: 'max(16px, env(safe-area-inset-left, 0px))',
  bottom: 'calc(env(safe-area-inset-bottom, 0px) + 146px)',
}
const ICON_STYLE_DESKTOP: React.CSSProperties = { right: 24, bottom: 24 }

const MuteIcon = (): React.ReactElement => (
  <svg width='20' height='20' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
    <path d='M11 5 6 9H3v6h3l5 4V5z' fill='currentColor' />
    <line x1='16' y1='9' x2='22' y2='15' />
    <line x1='22' y1='9' x2='16' y2='15' />
  </svg>
)

// Shown while there is no sound: the hint's text near the top for a few seconds, then a mute icon that stays until the sound runs. A press
// on either asks for the microphone again, inside the press (see createSoundPrompt and AudioLifecycle.retry).
export const SoundHint = (): React.ReactElement | null => {
  const { hint, mode } = useSyncExternalStore(soundHint.subscribe, soundHint.get)
  const mobileShell = useMobileShell()
  if (!hint || !mode) return null
  const text = hintText(hint, mobileShell ? 'Tap' : 'Click')
  if (mode === 'icon') {
    return (
      <button
        type='button'
        aria-label={text}
        title={text}
        onClick={soundHint.press}
        className='fixed z-[860] flex h-10 w-10 items-center justify-center rounded-full border border-[#3A3A3A] bg-black/60 text-[#EDEDED] shadow-lg backdrop-blur-sm'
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
      <button
        type='button'
        onClick={soundHint.press}
        className='pointer-events-auto rounded-full bg-black/70 px-5 py-2.5 text-base font-medium leading-snug text-white shadow-lg backdrop-blur-sm'>
        {text}
      </button>
    </div>
  )
}
