import type { PeopleConfigSection, PeopleTrail } from '../../config/configDefaults'
import { isFreeOption } from '../../config/freeOptions.config'
import { usesOutlines } from '../../visualization/layers/plan'
import type { RegionsState } from '../../visualization/person-mask'

// What the Video layer's People tab shows and says, kept apart from the component (PeopleConfigBody.tsx) so it can be tested without a page.

/** The Follow effects, in the order of their chips. Each is a switch, and they combine. */
export const FOLLOW_KEYS = ['thirdEye', 'tunnel', 'lean'] as const
export type FollowKey = typeof FOLLOW_KEYS[number]

/** Whether a look has a people effect on: a trail, an outline effect or a Follow effect, whether or not that one has a layer to act on. */
export const usesPeopleEffect = (people: PeopleConfigSection): boolean =>
  people.trail.value !== 'off' || usesOutlines(people) || FOLLOW_KEYS.some((key) => people[key].value)

/** The outline effects, in the order of their chips. Each is a switch, and they combine. */
export const OUTLINE_KEYS = ['contours', 'shockwave', 'glow', 'disperse'] as const
export type OutlineKey = typeof OUTLINE_KEYS[number]

const ownerOf = (on: readonly OutlineKey[]): OutlineKey | null => on.find((key) => isFreeOption('peopleOutline', key)) ?? on[0] ?? null

/**
 * Which outline effect each of the controls they share answers to, for its lock (OptionKnobs): of the ones that are on and read it a free one
 * first, since that keeps the control open on every plan. Null with none on. The people's and the logo's effects share their free list.
 */
export const outlineOwners = (effects: Pick<PeopleConfigSection, OutlineKey>): { direction: OutlineKey | null; reach: OutlineKey | null } => {
  const on = OUTLINE_KEYS.filter((key) => effects[key].value)
  return { direction: ownerOf(on.filter((key) => key === 'contours' || key === 'shockwave')), reach: ownerOf(on) }
}

type PeopleTabConditions = {
  flagOn: boolean
  /** The people section now. */
  current: PeopleConfigSection
  /** The people section as the loaded preset had it. It keeps the tab in place when its only effect is switched off. */
  loaded: PeopleConfigSection
}

/** Whether the Video layer has its People tab. With the `peopleEffects` flag off, only a look that uses an effect, or whose preset did, has it. */
export const showsPeopleTab = ({ flagOn, current, loaded }: PeopleTabConditions): boolean =>
  flagOn || usesPeopleEffect(current) || usesPeopleEffect(loaded)

const CANNOT_RUN = 'This browser or graphics card cannot run the people model'

export type PeopleNotice = {
  /** The effects cannot show here, so their controls are greyed out. */
  isBlocked: boolean
  /** The model can be tried again: by a click on the trail that is on, or by switching an outline effect on. */
  canRetry: boolean
  /**
   * The camera failed: a click on the trail that is on opens it again. Kept apart from `canRetry`, since this can be tried any number of
   * times, and a chip that only switches its effect on and off must still switch it off.
   */
  isCameraDown?: boolean
  /** What to tell the viewer in the info strip, or null when the effects run. */
  text: string | null
}

/**
 * What keeps the people effects from showing. `canRun` is whether the model can run here at all (WebGPU), known before anything is
 * tried, and `isVideoOn` whether the Video layer shows a clip or the camera, which is what people are found in.
 */
export const peopleNotice = ({ phase, message, canRetry = false, isCameraFailure = false }: RegionsState, canRun: boolean, isVideoOn: boolean): PeopleNotice => {
  if (!canRun) return { isBlocked: true, canRetry: false, text: `${CANNOT_RUN}, so the people effects are off` }
  if (phase === 'failed') {
    const reason = message ?? 'The people model stopped working'
    const text = `${reason}, so the people effects are off${canRetry || isCameraFailure ? '. Click the effect to try again' : ''}`
    if (isCameraFailure) return { isBlocked: false, canRetry, isCameraDown: true, text }
    return { isBlocked: !canRetry, canRetry, text }
  }
  if (!isVideoOn) return { isBlocked: false, canRetry: false, text: 'People are found in the Video, which is off or has nothing selected, so the people effects do not show' }
  return { isBlocked: false, canRetry: false, text: null }
}

/** What a Trail chip says: its name, with how far the model's download is on the one that is picked, since picking it started it. */
export const trailChipText = (label: string, isPicked: boolean, isOff: boolean, { phase, percent }: RegionsState): string => {
  if (!isPicked || isOff) return label
  if (phase === 'downloading') return `${label} · ${percent}%`
  if (phase === 'starting') return `${label} …`
  return label
}

/** What a click on a Trail chip does: picks it, or with the model or the camera failed tries again when it is the one already picked. Nothing while blocked, except Off. */
export const trailClick = (option: PeopleTrail, picked: PeopleTrail, { isBlocked, canRetry, isCameraDown }: PeopleNotice): 'pick' | 'retry' | 'none' => {
  if (option === 'off') return option === picked ? 'none' : 'pick'
  if (isBlocked) return 'none'
  if (option === picked) return canRetry || isCameraDown ? 'retry' : 'none'
  return 'pick'
}

/** What an outline chip says: its name, with how far the model's download is while the chip is on, since switching it on started it. */
export const outlineChipText = (label: string, isOn: boolean, regions: RegionsState): string => trailChipText(label, isOn, !isOn, regions)

/**
 * What a click on an outline chip does: 'toggle' switches it, and 'retry' switches it on and tries the model again, after a failure that
 * another try may fix. One that is on can always be switched off. One that is off cannot be switched on while blocked.
 */
export const outlineClick = (isOn: boolean, { isBlocked, canRetry }: PeopleNotice): 'toggle' | 'retry' | 'none' => {
  if (isOn) return 'toggle'
  if (isBlocked) return 'none'
  return canRetry ? 'retry' : 'toggle'
}

/** The outline chips that flash on a beat: the ones that are on, since all of them act on it. None while the effects cannot show. */
export const pulsingOutlines = (people: Pick<PeopleConfigSection, OutlineKey>, { isBlocked }: Pick<PeopleNotice, 'isBlocked'>): OutlineKey[] =>
  isBlocked ? [] : OUTLINE_KEYS.filter((key) => people[key].value)

/**
 * Which of the People tab's controls have nothing to act on, and so are dimmed (never hidden, so the tab does not jump): Length, Silhouette
 * and Mask Layers without a trail, the Out / In switch without Contours or Shockwave, and Reach without any outline effect. All of them while the effects cannot show.
 */
export const peopleDimmed = (people: Pick<PeopleConfigSection, 'trail' | OutlineKey>, { isBlocked }: Pick<PeopleNotice, 'isBlocked'>): { length: boolean; direction: boolean; reach: boolean } => ({
  length: isBlocked || people.trail.value === 'off',
  direction: isBlocked || !(people.contours.value || people.shockwave.value),
  reach: isBlocked || !usesOutlines(people),
})

/** What a Follow chip says and what a click on it does: the same as an outline chip, a switch that started the model when it went on. */
export const followChipText = outlineChipText
export const followClick = outlineClick

/**
 * Which Follow chips have nothing to act on, and so are dimmed: the Third eye places the logo, and Tunnel and Lean
 * move Orbit and the fractal. A dimmed chip can still be switched, so a look can be set up before its layer is on, and switching it never
 * adds or enables a layer. All of them while the effects cannot show.
 */
export const followDimmed = ({ logo, orbit, fractal }: { logo: boolean; orbit: boolean; fractal: boolean }, { isBlocked }: Pick<PeopleNotice, 'isBlocked'>): Record<FollowKey, boolean> => ({
  thirdEye: isBlocked || !logo,
  tunnel: isBlocked || !(orbit || fractal),
  lean: isBlocked || !(orbit || fractal),
})
