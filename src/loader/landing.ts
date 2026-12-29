// The landing's state, kept free of the DOM so it can be tested: a first visit's loading screen, which stays once loading is over and
// waits for a choice.

import type { TrackEvent } from '../tour/analytics'

/** loading: the title is still drawing together. landing: the choices are up, for as long as it takes. guiding: the tour was chosen, up to the answer to the guide's welcome. leaving: over (or the loader was dismissed). */
export type LandingPhase = 'loading' | 'landing' | 'guiding' | 'leaving'
/** tour: "Show me the way". explore: "Explore the visualizer". */
export type LandingChoice = 'tour' | 'explore'

export type LandingActions = {
  /** Asks for the microphone. Runs first and synchronously, so it counts as the click. The tour asks later, from the guide's welcome. */
  requestMicrophone: () => void
  /** Asks for it without a click, for a tour whose guide never came. */
  startMicrophone: () => void
  /** Remembers the answer, so the next visit skips the landing. */
  markSeen: (choice: LandingChoice) => void
  track: TrackEvent
}

/** Where a choice leads: free play, or the eye guide. */
export type LandingExits = { dismiss: () => void; handOff: () => void }

const attempt = (action: () => void): void => {
  try {
    action()
  } catch (error: unknown) {
    console.error('A landing choice could not finish:', error)
  }
}

export class Landing {
  private phase: LandingPhase = 'loading'

  constructor(private readonly actions: LandingActions, private readonly exits: LandingExits) {}

  getPhase = (): LandingPhase => this.phase

  /** Loading is over: the choices show. Nothing but a choice (or `leave`) moves on from here. */
  loaded = (): void => {
    if (this.phase !== 'loading') return
    this.phase = 'landing'
    this.actions.track({ name: 'Landing shown' })
  }

  /** A click on a choice. Only the first counts, and it always leads on, whatever fails on the way. */
  choose = (choice: LandingChoice): void => {
    if (this.phase !== 'landing') return
    const isTour = choice === 'tour'
    this.phase = isTour ? 'guiding' : 'leaving'
    if (!isTour) attempt(this.actions.requestMicrophone)
    attempt(() => this.actions.markSeen(choice))
    this.actions.track({ name: 'Landing choice', choice })
    if (isTour) this.exits.handOff()
    else this.exits.dismiss()
  }

  /** The guide's welcome was answered, or the loader was dismissed without a choice (no WebGL). */
  leave = (): void => {
    this.phase = 'leaving'
  }

  /** The tour's guide never came. They land in free play without having had the tour, so a later visit offers it. */
  giveUp = (): void => {
    attempt(this.actions.startMicrophone)
    attempt(() => this.actions.markSeen('explore'))
  }
}
