import React, { useSyncExternalStore } from 'react'

import { soundHint } from '../audioanalysis/sound-hint'

const HINT_TEXT = {
  tap: 'Tap to start sound',
  blocked: 'Sound is blocked. Allow the microphone in your browser settings.',
} as const

// The line near the top of the screen on mobile when the sound did not start at load, clear of the bottom bar and the account badge. It lets every tap through to the page, which is what starts the sound.
export const SoundHint = (): React.ReactElement | null => {
  const hint = useSyncExternalStore(soundHint.subscribe, soundHint.get)
  if (!hint) return null
  return (
    <div
      role='status'
      className='pointer-events-none fixed inset-x-0 z-20 flex justify-center px-4 text-center'
      style={{ top: 'calc(env(safe-area-inset-top, 0px) + 76px)' }}>
      <span className='rounded-full bg-black/70 px-5 py-2.5 text-base font-medium leading-snug text-white shadow-lg backdrop-blur-sm'>{HINT_TEXT[hint]}</span>
    </div>
  )
}
