import type { TourStep } from '../../tour/tourSteps'

// What the eye points at once the save step is over, before it bows out.

/** preset: the saved look in the menu. plans: the account, for a plan that closes the third eye. signUp: the account, for a visitor without one. */
export type ClosingStop = 'preset' | 'plans' | 'signUp'

type ClosingInput = {
  /** Whether the look from the tour is in their account. */
  isSaved: boolean
  isSignedIn: boolean
  /** Whether their plan has every option. Null while it loads. */
  hasAllOptions: boolean | null
  /** The plans open by themselves after the tour: they were asked for before the sign-up. */
  wantsPlans: boolean
}

export const closingStops = ({ isSaved, isSignedIn, hasAllOptions, wantsPlans }: ClosingInput): ClosingStop[] => {
  if (!isSignedIn) return ['signUp']
  const stops: ClosingStop[] = isSaved ? ['preset'] : []
  return hasAllOptions === false && !wantsPlans ? [...stops, 'plans'] : stops
}

/** A stop as a step, for the eye to find its place by. */
export type ClosingStep = Pick<TourStep, 'parts' | 'menu' | 'closesSheet'> & { id: ClosingStop; layer?: undefined }

export const CLOSING_STEPS: Record<ClosingStop, ClosingStep> = {
  preset: {
    id: 'preset',
    parts: [{ line: 'Your visual is saved. Here it is, with your presets.' }],
    menu: ({ shell }) => ({ page: 'presets', target: 'saved-preset', wayBack: [shell === 'sidebar' ? 'sidebar-tab' : 'dock-menu'], label: 'Presets' }),
  },
  plans: {
    id: 'plans',
    parts: [{
      line: 'Your third eye rests for now. Lucid and Third Eye keep it open.',
      hint: 'Your account and plan are up here. Move the mouse to this corner to find them again.',
      onPhone: { hint: 'Your account and plan are up here.' },
    }],
    menu: () => ({ target: 'account', wayBack: [] }),
    closesSheet: true,
  },
  signUp: {
    id: 'signUp',
    parts: [{
      line: 'I\'ll hold on to this visual for you. Create an account to save it.',
      hint: 'You can sign in up here. Move the mouse to this corner to find it again.',
      onPhone: { hint: 'You can sign in up here anytime.' },
    }],
    menu: () => ({ target: 'account', wayBack: [] }),
    closesSheet: true,
  },
}

/** The eye's last line. The third eye only stays open on a plan with every option. */
export const goodbyeLine = (hasAllOptions: boolean | null): string =>
  hasAllOptions ? 'Your third eye stays open. Come back anytime.' : 'Come back anytime.'
