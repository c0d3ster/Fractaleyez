import type { SoundHint } from './audio-lifecycle'

/** How long the hint's text stays up before it shrinks to the mute icon. */
export const HINT_TEXT_MS = 4000

/** What the screen shows while there is no sound: the hint's text, the mute icon in its place, or nothing. */
export type SoundPromptMode = 'text' | 'icon' | null

export type SoundPromptView = { readonly hint: SoundHint; readonly mode: SoundPromptMode }

type Timers = {
  setTimeout: (callback: () => void, ms: number) => unknown
  clearTimeout: (handle: unknown) => void
}

const HIDDEN: SoundPromptView = { hint: null, mode: null }

const defaultTimers: Timers = {
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
}

// The sound hint, written by the audio lifecycle in main.ts and read by the SoundHint component. The text shows for HINT_TEXT_MS (or until
// a press on it), then the mute icon takes its place until the sound starts; a press on either asks for the sound again. Once shrunk it
// stays an icon while the sound is off, so a failed retry does not bring the text back; running sound resets it.
export const createSoundPrompt = (timers: Timers = defaultTimers) => {
  let view: SoundPromptView = HIDDEN
  let collapsed = false
  let timer: unknown = null
  let retry: (() => void) | null = null
  const listeners = new Set<() => void>()

  const clearTimer = (): void => {
    if (timer === null) return
    timers.clearTimeout(timer)
    timer = null
  }

  const show = (next: SoundPromptView): void => {
    if (next.hint === view.hint && next.mode === view.mode) return
    view = next
    listeners.forEach((listener) => listener())
  }

  const collapse = (): void => {
    clearTimer()
    collapsed = true
    if (view.hint) show({ hint: view.hint, mode: 'icon' })
  }

  return {
    get: (): SoundPromptView => view,
    /** The lifecycle's hint: null once the sound runs. */
    set: (hint: SoundHint): void => {
      if (!hint) {
        clearTimer()
        collapsed = false
        show(HIDDEN)
        return
      }
      if (collapsed) return show({ hint, mode: 'icon' })
      if (view.mode === null) timer = timers.setTimeout(collapse, HINT_TEXT_MS)
      show({ hint, mode: 'text' })
    },
    /** The request to run on a press, set by main.ts. It must resume the context and open the microphone before awaiting anything. */
    setRetry: (next: (() => void) | null): void => {
      retry = next
    },
    /** A press on the text or the icon: asks for the sound again in this same call stack, and leaves the icon up until the sound starts. */
    press: (): void => {
      retry?.()
      if (view.hint) collapse()
    },
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export const soundHint = createSoundPrompt()
