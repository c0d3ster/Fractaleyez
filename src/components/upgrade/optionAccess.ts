import { includesGroup, isFreeOption, type OptionFeatures, type OptionGroup } from '../../config/freeOptions.config'

/** locked: previews, then prompts. marked: open for now, during a tour. open: free, or in the plan. */
export type OptionAccess = 'locked' | 'marked' | 'open'

/** Who is asking: their plan (null for a guest, or until it has loaded), whether they are signed in and whether a tour is on. */
export type OptionAccessInput = {
  entitlements: { features: OptionFeatures } | null
  tourUnlocked: boolean
  isSignedIn: boolean
}

/** What a tour opens. A new group stays locked during it unless it is added here. */
const TOUR_GROUPS: readonly OptionGroup[] = ['fractalType', 'orbitType', 'logoType', 'fractalShape', 'peopleTrail', 'peopleOutline', 'peopleFollow', 'logoOutline']

/** The one rule for whether an option can be used. The server has its own for saves, which the tour doesn't change. */
export const optionAccess = (group: OptionGroup, option: number | string, { entitlements, tourUnlocked, isSignedIn }: OptionAccessInput): OptionAccess => {
  // A signed-in viewer's plan may still be loading, or `/api/me` failing: it could include everything, and the server refuses a save if not.
  const isPlanUnknown = isSignedIn && entitlements === null
  if (isPlanUnknown || (entitlements !== null && includesGroup(entitlements.features, group)) || isFreeOption(group, option)) return 'open'
  return tourUnlocked && TOUR_GROUPS.includes(group) ? 'marked' : 'locked'
}
