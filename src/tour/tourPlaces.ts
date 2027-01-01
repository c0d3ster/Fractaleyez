import type { LayersConfigSection, LayerType } from '../config/configDefaults'
import { SUB_TAB_LABELS } from '../components/config/subTabs'
import { isLayerOn as isOn } from '../config/layerStack'
import { LAYER_REGISTRY, layerType } from '../config/layers'
import type { TourSnapshot } from './tourController'
import type { StepMenu, StepPart, TourShell } from './tourSteps'
import type { TourTarget } from './tourTargets'

export type PartOffer = {
  /** Whether the Video has somebody in it to find. */
  hasPeople: boolean
}

const isOffered = ({ needsPeople }: StepPart, { hasPeople }: PartOffer): boolean => !needsPeople || hasPeople

/** The part a step is on. */
export const partOf = ({ step: { parts }, beat }: { step: Pick<TourSnapshot['step'], 'parts'>; beat: number }): StepPart => parts[beat] ?? parts[0]

/** The part a step should be on: the first that wasn't done, and once the step's task is, the extra. It stays where it is with none left. */
export const wantedBeat = ({ step: { parts }, beat, progress, isStepDone }: Pick<TourSnapshot, 'step' | 'beat' | 'progress' | 'isStepDone'>, offer: PartOffer): number => {
  const isLeft = ({ isOver }: StepPart): boolean => isOver?.(progress) === false
  if (!isStepDone) {
    const left = parts.findIndex((part, index) => !part.isExtra && isLeft(part) && (index === beat || isOffered(part, offer)))
    return left === -1 ? beat : left
  }
  const extra = parts.findIndex((part, index) => part.isExtra && isOffered(part, offer) && (index === beat || isLeft(part)))
  if (extra !== -1) return extra
  // A part that can't be done any more gives way to the one that always can.
  const current = parts[beat]
  return current && !isOffered(current, offer) ? Math.max(0, parts.findIndex(({ needsPeople }) => !needsPeople)) : beat
}

/** Whether what the step asks for right now was done, so there is nothing left to say but to go on. */
export const isTaskDone = (snapshot: Pick<TourSnapshot, 'step' | 'beat' | 'progress' | 'isStepDone'>): boolean => {
  const { isExtra, isOver } = partOf(snapshot)
  return snapshot.isStepDone && (!isExtra || isOver?.(snapshot.progress) === true)
}

/** Which of the step's parts it is on, for a step with more than one. */
export const countOf = ({ step: { parts }, beat }: Pick<TourSnapshot, 'step' | 'beat'>, offer: PartOffer): { number: number; total: number } | undefined => {
  const isCounted = (part: StepPart, index: number): boolean => index === beat || isOffered(part, offer)
  const total = parts.filter(isCounted).length
  return total > 1 ? { number: parts.slice(0, beat + 1).filter(isCounted).length, total } : undefined
}

type TextInput = { part: StepPart; isPhone: boolean; isLogoOn: boolean }

/** What the eye says for a part, and the smaller line under it. */
export const textOf = ({ part: { line, hint, logoHint, onPhone }, isPhone, isLogoOn }: TextInput): { line: string; hint: string | undefined } => {
  const own = (isPhone ? onPhone?.hint : undefined) ?? hint
  return {
    line: (isPhone ? onPhone?.line : undefined) ?? line,
    hint: [own, isLogoOn ? logoHint : undefined].filter(Boolean).join(' ') || undefined,
  }
}

type TrailInput = { layer: LayerType; part: StepPart; shell: TourShell; isLayerOn: boolean; /** Whether the stack lists the layer at all. */ isInStack?: boolean }

/**
 * What to point at for a part, best first: the control, then each step of the way back to it, for a visitor who closed the menu or went
 * somewhere else in it. The first that is there is the one.
 */
export const trailOf = ({ layer, part: { target, subTabs }, shell, isLayerOn, isInStack = true }: TrailInput): TourTarget[] => {
  const subTab = subTabs?.[shell]
  const control: TourTarget[] = isLayerOn ? [...(target ? [target] : []), ...(subTab ? [`tab-${layer}-${subTab}` as const] : [])] : [`switch-${layer}`]
  // A layer that isn't in the stack has no switch or section: the list is where it is added.
  const list: TourTarget[] = isInStack ? [] : ['layers']
  return shell === 'sidebar'
    ? [...control, `section-${layer}`, ...list, 'sidebar-tab']
    : [...control, `section-${layer}`, `layer-${layer}`, ...list, 'menu-layers', `dock-${layer}`]
}

type HintInput = {
  layer: LayerType
  part: StepPart
  /** The part's own hint. */
  hint: string | undefined
  shell: TourShell
  isLayerOn: boolean
  isInStack?: boolean
  /** What of the trail is being pointed at. */
  found: TourTarget | null
}

/** What the eye says while a step's layer is off, since nothing else in the step can be done before that. `hintOf` says how. */
export const offLineOf = (layer: LayerType): string => `First, turn ${LAYER_REGISTRY[layer].label} on.`

/** The small line under what the eye says: how to turn the layer on, or how to get back to the step. */
export const hintOf = ({ layer, part, hint, shell, isLayerOn, isInStack = true, found }: HintInput): string | undefined => {
  const { label, hotkey } = LAYER_REGISTRY[layer]
  if (found === 'sidebar-tab') return `Open the Menu to go on. This step is under ${label}.`
  if (found === `dock-${layer}`) return `Press and hold the ${label} button to go on.`
  if (!isLayerOn && !isInStack) return shell === 'sidebar' ? `Press ${hotkey.toUpperCase()}, or use + Add layer, to turn ${label} on.` : `Tap + Add layer to bring ${label} in.`
  if (!isLayerOn) return shell === 'sidebar' ? `Press ${hotkey.toUpperCase()}, or click its icon, to turn it on.` : 'Tap its icon to turn it on.'
  if (found === null || found === part.target) return hint
  const subTab = part.subTabs?.[shell]
  return `It's under ${subTab && found === `tab-${layer}-${subTab}` ? SUB_TAB_LABELS[subTab] : label}.`
}

/** What to point at for a step that is somewhere else in the menu, best first: its control, what does the same, then the way back. */
export const menuTrailOf = ({ target, orElse = [], wayBack }: StepMenu): TourTarget[] => [target, ...orElse, ...wayBack]

/** The small line under what the eye says for such a step: its own at the control or at what does the same, else the way back. */
export const menuHintOf = ({ target, wayBack, label }: StepMenu, hint: string | undefined, found: TourTarget | null): string | undefined => {
  if (found === null || found === target || !wayBack.includes(found)) return hint
  if (found === 'sidebar-tab' || found === 'dock-menu') return `Open the Menu to go on. This step is under ${label}.`
  return `It's under ${label}.`
}

/** The layer to show the blend picker of: the front one that is on, else the front one. */
export const frontLayerOf = (layers: LayersConfigSection): LayerType | null => {
  const frontFirst = [...layers.order].reverse()
  const id = frontFirst.find((each) => isOn(layers, each)) ?? frontFirst[0]
  return id === undefined ? null : layerType(id)
}
