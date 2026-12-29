import type { LayerType } from '../config/configDefaults'
import type { EffectSwitchKey } from '../config/effects'
import type { FeatureFlag } from '../config/featureFlags'
import type { LayerSubTab } from '../components/config/subTabs'
import type { MicOutcome, TourEvent, TourPick } from './tourEvents'
import type { TourTarget } from './tourTargets'

/** What the visitor has done since the step started. */
export type StepProgress = {
  heardBeat: boolean
  hasSteered: boolean
  isCameraLive: boolean
  picks: ReadonlySet<TourPick>
  /** Every effect switched on, also when it is off again. */
  effectsTried: ReadonlySet<EffectSwitchKey>
}

export const NO_PROGRESS: StepProgress = { heardBeat: false, hasSteered: false, isCameraLive: false, picks: new Set(), effectsTried: new Set() }

/** The clips and the camera take each other's place, so only the last one picked counts. */
const REPLACES: Partial<Record<TourPick, TourPick>> = { clip: 'camera', camera: 'clip' }

const withPick = (picks: ReadonlySet<TourPick>, pick: TourPick): ReadonlySet<TourPick> =>
  new Set([...[...picks].filter((each) => each !== REPLACES[pick]), pick])

export const withEvent = (progress: StepProgress, event: TourEvent): StepProgress => {
  switch (event.type) {
  case 'beat':
    return progress.heardBeat ? progress : { ...progress, heardBeat: true }
  case 'steer':
    return progress.hasSteered ? progress : { ...progress, hasSteered: true }
  case 'camera':
    return progress.isCameraLive === event.isLive ? progress : { ...progress, isCameraLive: event.isLive }
  case 'pick':
    return progress.picks.has(event.pick) ? progress : { ...progress, picks: withPick(progress.picks, event.pick) }
  case 'effect':
    return !event.on || progress.effectsTried.has(event.effect) ? progress : { ...progress, effectsTried: new Set([...progress.effectsTried, event.effect]) }
  case 'layer':
  case 'mic':
    return progress
  }
}

export type StepState = StepProgress & {
  mic: MicOutcome | null
  isLayerOn: (layer: LayerType) => boolean
}

export type TourStepId = 'sound' | 'fractal' | 'orbit' | 'logo' | 'video' | 'layers' | 'effects' | 'steering' | 'setup' | 'save'

/** The two menus the tour leads through: the desktop's sidebar and the phone's menu sheet. */
export type TourShell = 'sidebar' | 'sheet'

/** A control a step points at. */
export type StepPlace = {
  target: TourTarget
  /** The layer's sub-tab it is under, where that menu has one. */
  subTabs?: Partial<Record<TourShell, LayerSubTab>>
  /** The pick after which the step points at its next place. */
  until?: TourPick
  /** Skipped while this is off, since the control isn't there. */
  flag?: FeatureFlag
}

export type TourStep = {
  id: TourStepId
  name: string
  /** What the eye says, a line per beat. Drafts, to be replaced (docs/prd/onboarding.md). */
  lines: readonly [string, ...string[]]
  /** The layer being worked on: at full strength, with the others dimmed behind it. */
  layer?: LayerType
  /** What to point at, in order. */
  places?: readonly StepPlace[]
  /** A smaller line under what the eye says. */
  hint?: string
  /** Whether the task is done. A step without one only ends with Next. */
  isDone?: (state: StepState) => boolean
  /** Done, it still waits for Next instead of moving on by itself. */
  waitsForNext?: boolean
  /** The same, only once one of these was picked. */
  waitsAfter?: readonly TourPick[]
}

const EFFECTS_TO_TRY = 2

const isPicked = ({ picks }: StepState, wanted: readonly TourPick[]): boolean => wanted.some((pick) => picks.has(pick))

const layerStep = (layer: LayerType, isPickMade: (state: StepState) => boolean): Pick<TourStep, 'id' | 'layer' | 'isDone'> => ({
  id: layer,
  layer,
  isDone: (state) => state.isLayerOn(layer) && isPickMade(state),
})

export const TOUR_STEPS: readonly TourStep[] = [
  // Only an open microphone can bring a beat, also one allowed on an earlier visit, which has no outcome to wait for. A refusal since then rules it out.
  { id: 'sound', name: 'Sound', lines: ['Play something. I see what you hear.'], isDone: ({ heardBeat, mic }) => heardBeat && (mic === null || mic === 'granted') },
  {
    ...layerStep('fractal', (state) => isPicked(state, ['shape'])),
    name: 'Fractal',
    lines: ['Every Type is open to you for now. Try one that calls to you.'],
    places: [
      { target: 'types-fractal', subTabs: { sheet: 'type' }, until: 'fractalType', flag: 'fractalTypes' },
      { target: 'shapes', subTabs: { sheet: 'shape' } },
    ],
  },
  {
    ...layerStep('orbit', (state) => isPicked(state, ['sprite'])),
    name: 'Orbit',
    lines: ['Now set something in motion around it.'],
    places: [
      { target: 'types-orbit', subTabs: { sheet: 'shape' }, until: 'orbitType', flag: 'orbitTypes' },
      { target: 'sprites', subTabs: { sidebar: 'sprites', sheet: 'sprites' } },
    ],
  },
  {
    ...layerStep('logo', (state) => isPicked(state, ['logo'])),
    name: 'Logo',
    lines: ['This eye can stay with you, or show me a mark of your own.'],
    hint: 'Upload your own under Yours.',
    places: [{ target: 'logo-images', subTabs: { sidebar: 'image', sheet: 'image' } }],
  },
  {
    // Choosing the camera is not enough: it may be blocked.
    ...layerStep('video', (state) => isPicked(state, ['clip']) || (isPicked(state, ['camera']) && state.isCameraLive)),
    name: 'Video',
    lines: ['Choose what moves behind everything. Or turn the camera on and step inside the visual yourself.'],
    places: [{ target: 'clips', subTabs: { sidebar: 'clips', sheet: 'clips' } }],
    // Time to look at themselves, and on a phone to choose Front or Rear.
    waitsAfter: ['camera'],
  },
  {
    id: 'layers',
    name: 'Layers',
    lines: [
      'All of it together. What is in front covers what is behind, and you choose the order.',
      'Each layer has its own strength, and its own way to blend with the rest.',
      'Fractal and Orbit can crowd each other. Turn one down, or off, until it feels right.',
    ],
  },
  {
    id: 'effects',
    name: 'Effects',
    lines: ['Now make it feel. Try two effects, then pick your colors.'],
    isDone: ({ effectsTried, picks }) => effectsTried.size >= EFFECTS_TO_TRY && picks.has('palette'),
  },
  // Moving on at the first touch would leave them wondering what happened.
  { id: 'steering', name: 'Steering', lines: ['Move through it. The visual follows your hand.'], isDone: ({ hasSteered }) => hasSteered, waitsForNext: true },
  { id: 'setup', name: 'Setup', lines: ['It is at its best with the menu on a second screen, and the visual whole on the big one.'] },
  { id: 'save', name: 'Save', lines: ['Save the visual your third eye made.'] },
]
