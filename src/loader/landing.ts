// The landing's state, kept free of the DOM so it can be tested: a first visit's loading screen, which stays once loading is over and
// waits for a choice.

/** loading: the title is still drawing together. landing: the choices are up, for as long as it takes. leaving: one was made (or the loader was dismissed). */
export type LandingPhase = 'loading' | 'landing' | 'leaving'
/** tour: "Show me the way". explore: "Explore the visualizer". */
export type LandingChoice = 'tour' | 'explore'

export type LandingActions = {
  /** Asks for the microphone. Runs first and synchronously, so it counts as the click. */
  requestMicrophone: () => void
  /** Remembers that the landing was answered, so the next visit skips it. */
  markSeen: () => void
}

const attempt = (action: () => void): void => {
  try {
    action()
  } catch (error: unknown) {
    console.error('A landing choice could not finish:', error)
  }
}

export class Landing {
  private phase: LandingPhase = 'loading'

  constructor(private readonly actions: LandingActions, private readonly dismiss: () => void) {}

  getPhase = (): LandingPhase => this.phase

  /** Loading is over: the choices show. Nothing but a choice (or `leave`) moves on from here. */
  loaded = (): void => {
    if (this.phase === 'loading') this.phase = 'landing'
  }

  /** A click on a choice. Only the first counts, and it always dismisses, whatever fails on the way. The tour does what Explore does until its hand-off exists (M2.2 in docs/prd/onboarding.md). */
  choose = (_choice: LandingChoice): void => {
    if (this.phase !== 'landing') return
    this.phase = 'leaving'
    attempt(this.actions.requestMicrophone)
    attempt(this.actions.markSeen)
    this.dismiss()
  }

  /** The loader was dismissed without a choice (no WebGL). */
  leave = (): void => {
    this.phase = 'leaving'
  }
}
