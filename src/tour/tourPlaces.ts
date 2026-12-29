import type { LayerType } from '../config/configDefaults'
import type { FeatureFlag } from '../config/featureFlags'
import { LAYER_REGISTRY } from '../config/layers'
import type { TourPick } from './tourEvents'
import type { StepPlace, TourShell, TourStep } from './tourSteps'
import type { TourTarget } from './tourTargets'

/** The place a step is at: its first that hasn't had its pick. Null for a step without any. */
export const placeOf = ({ places = [] }: TourStep, picks: ReadonlySet<TourPick>, isEnabled: (flag: FeatureFlag) => boolean): StepPlace | null =>
  places
    .filter(({ flag }) => !flag || isEnabled(flag))
    .find(({ until }) => !until || !picks.has(until)) ?? null

type TrailInput = { layer: LayerType; place: StepPlace; shell: TourShell; isLayerOn: boolean }

/**
 * What to point at for a place, best first: the control, then each step of the way back to it, for a visitor who closed the menu or went
 * somewhere else in it. The first that can be seen is the one.
 */
export const trailOf = ({ layer, place, shell, isLayerOn }: TrailInput): TourTarget[] => {
  const subTab = place.subTabs?.[shell]
  const control: TourTarget[] = isLayerOn ? [place.target, ...(subTab ? [`tab-${layer}-${subTab}` as const] : [])] : [`switch-${layer}`]
  return shell === 'sidebar'
    ? [...control, `section-${layer}`, 'sidebar-tab']
    : [...control, `section-${layer}`, `layer-${layer}`, 'menu-layers', `dock-${layer}`]
}

type HintInput = {
  step: TourStep
  shell: TourShell
  isLayerOn: boolean
  /** What of the trail is being pointed at. */
  found: TourTarget | null
}

/** The small line under what the eye says: how to turn the layer on, or how to get back to the step. */
export const hintOf = ({ step: { layer, hint, places = [] }, shell, isLayerOn, found }: HintInput): string | undefined => {
  if (!layer) return hint
  const { label, hotkey } = LAYER_REGISTRY[layer]
  if (found === 'sidebar-tab') return `Open the Menu to go on. This step is under ${label}.`
  if (found === `dock-${layer}`) return `Press and hold the ${label} button to go on.`
  if (!isLayerOn) return shell === 'sidebar' ? `Press ${hotkey.toUpperCase()}, or click its icon, to turn ${label} on.` : `Tap its icon to turn ${label} on.`
  const isAtControl = found === null || found.startsWith('tab-') || places.some(({ target }) => target === found)
  return isAtControl ? hint : `This step is under ${label}.`
}
