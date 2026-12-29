/** The parts of the AudioLifecycle that ask for the microphone. */
export type MicRequester = {
  request: () => boolean
  start: () => void
}

// The microphone request for code outside main.ts (the plain-DOM loader, the UI chunk). On a first visit the microphone waits for it.
export const createMicRequest = () => {
  let requester: MicRequester | null = null
  return {
    /** Set by main.ts once the lifecycle exists. */
    setRequester: (next: MicRequester | null): void => {
      requester = next
    },
    /** Asks for the microphone from a click. Call it inside the click's handler, before any await. Returns true when it asked. */
    request: (): boolean => requester?.request() ?? false,
    /** Asks for it without a click, as at load, if nothing has asked yet. */
    startIfWaiting: (): void => requester?.start(),
  }
}

export const micRequest = createMicRequest()
