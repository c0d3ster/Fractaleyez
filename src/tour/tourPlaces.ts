import type { LayersConfigSection, LayerType } from '../config/configDefaults'
import type { FeatureFlag } from '../config/featureFlags'
import { isLayerOn as isOn } from '../config/layerStack'
import { LAYER_REGISTRY, layerType } from '../config/layers'
import type { TourPick } from './tourEvents'
import type { StepMenu, StepPlace, TourShell, TourStep } from './tourSteps'
import type { TourTarget } from './tourTargets'

/** The place a step is at: its first that hasn't had its pick. Null for a step without any. */
export const placeOf = ({ places = [] }: TourStep, picks: ReadonlySet<TourPick>, isEnabled: (flag: FeatureFlag) => boolean): StepPlace | null =>
  places
    .filter(({ flag }) => !flag || isEnabled(flag))
    .find(({ until }) => !until || !picks.has(until)) ?? null

type TrailInput = { layer: LayerType; place: StepPlace; shell: TourShell; isLayerOn: boolean; /** Whether the stack lists the layer at all. */ isInStack?: boolean }

/**
 * What to point at for a place, best first: the control, then each step of the way back to it, for a visitor who closed the menu or went
 * somewhere else in it. The first that can be seen is the one.
 */
export const trailOf = ({ layer, place, shell, isLayerOn, isInStack = true }: TrailInput): TourTarget[] => {
  const subTab = place.subTabs?.[shell]
  const control: TourTarget[] = isLayerOn ? [place.target, ...(subTab ? [`tab-${layer}-${subTab}` as const] : [])] : [`switch-${layer}`]
  // A layer that isn't in the stack has no switch or section: the list is where it is added.
  const list: TourTarget[] = isInStack ? [] : ['layers']
  return shell === 'sidebar'
    ? [...control, `section-${layer}`, ...list, 'sidebar-tab']
    : [...control, `section-${layer}`, `layer-${layer}`, ...list, 'menu-layers', `dock-${layer}`]
}

type HintInput = {
  step: TourStep
  shell: TourShell
  isLayerOn: boolean
  isInStack?: boolean
  /** What of the trail is being pointed at. */
  found: TourTarget | null
}

/** The small line under what the eye says: how to turn the layer on, or how to get back to the step. */
export const hintOf = ({ step: { layer, hint, places = [] }, shell, isLayerOn, isInStack = true, found }: HintInput): string | undefined => {
  if (!layer) return hint
  const { label, hotkey } = LAYER_REGISTRY[layer]
  if (found === 'sidebar-tab') return `Open the Menu to go on. This step is under ${label}.`
  if (found === `dock-${layer}`) return `Press and hold the ${label} button to go on.`
  if (!isLayerOn && !isInStack) return shell === 'sidebar' ? `Press ${hotkey.toUpperCase()}, or use + Add layer, to turn ${label} on.` : `Tap + Add layer to bring ${label} in.`
  if (!isLayerOn) return shell === 'sidebar' ? `Press ${hotkey.toUpperCase()}, or click its icon, to turn ${label} on.` : `Tap its icon to turn ${label} on.`
  const isAtControl = found === null || found.startsWith('tab-') || places.some(({ target }) => target === found)
  return isAtControl ? hint : `This step is under ${label}.`
}

/** The same for a step that is somewhere else in the menu. */
export const menuHintOf = ({ target, wayBack, label }: StepMenu, hint: string | undefined, found: TourTarget | null): string | undefined => {
  if (found === null || found === target || !wayBack.includes(found)) return hint
  if (found === 'sidebar-tab' || found === 'dock-menu') return `Open the Menu to go on. This step is under ${label}.`
  return `This step is under ${label}.`
}

/** The layer to show the blend picker of: the front one that is on, else the front one. */
export const frontLayerOf = (layers: LayersConfigSection): LayerType | null => {
  const frontFirst = [...layers.order].reverse()
  const id = frontFirst.find((each) => isOn(layers, each)) ?? frontFirst[0]
  return id === undefined ? null : layerType(id)
}
