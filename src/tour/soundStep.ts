import type { MicOutcome } from './tourEvents'

/** How long to listen for a beat before Next shows, so a silent room isn't stuck. */
export const BEAT_WAIT_MS = 8000

const CANT_HEAR = 'I can\'t hear you yet. Let the mic in and I\'ll wake with the music.'
const NO_MIC = 'I can\'t find a microphone. Connect one and try again, or go on without sound.'

export type SoundState = {
  mic: MicOutcome | null
  /** The visitor pressed "Allow mic" on this step. */
  hasAsked: boolean
  /** BEAT_WAIT_MS went by since the last of these changed. */
  hasWaited: boolean
}

export type SoundOffer = {
  /** In place of the step's own line. */
  line?: string
  /** The button that asks for the microphone. */
  ask?: 'Allow mic' | 'Try again'
  /** The button that goes on without a beat. */
  goOn?: 'Next' | 'Continue without sound'
}

/**
 * What step 1 says and offers. A dismissed prompt is a denial too: "Try again" then prompts again, while a blocked microphone needs the
 * browser's setting, which the app's sound hint explains. A prompt left unanswered gets Next like a silent room.
 */
export const soundOffer = ({ mic, hasAsked, hasWaited }: SoundState): SoundOffer => {
  if (mic === 'denied' || mic === 'unavailable') return { line: mic === 'denied' ? CANT_HEAR : NO_MIC, ask: 'Try again', goOn: 'Continue without sound' }
  if (mic === 'granted' || hasAsked) return hasWaited ? { goOn: 'Next' } : {}
  return { ask: 'Allow mic', ...(hasWaited && { goOn: 'Continue without sound' }) }
}
