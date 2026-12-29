export type SetupOffer = {
  line: string
  /** Whether it offers to open the menu in a window of its own. */
  canPopOut: boolean
  /** The button that leaves the menu where it is. */
  goOn: 'Next' | 'Keep it here'
}

export type SetupState = {
  isPhone: boolean
  /** `window.screen.isExtended`, which Firefox and Safari don't have. */
  isExtended: boolean | undefined
}

/** What step 9 says and offers. A phone comes first: it can't open the window, whatever it is plugged into. */
export const setupOffer = ({ isPhone, isExtended }: SetupState): SetupOffer => {
  if (isPhone) return { line: 'On a computer, the menu pops out to a second screen so the visual fills the big one. Try it when you\'re at one.', canPopOut: false, goOn: 'Next' }
  if (isExtended === true) return { line: 'You have a second screen. Let the menu live there and keep the visual whole.', canPopOut: true, goOn: 'Keep it here' }
  return { line: 'The best way to run me: menu on a second screen, the visual whole on the big one. Connect one anytime and pop the menu out.', canPopOut: true, goOn: 'Next' }
}
