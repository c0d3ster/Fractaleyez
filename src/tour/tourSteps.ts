import type { LayerType } from '../config/configDefaults'
import type { EffectSwitchKey } from '../config/effects'
import type { MicOutcome, TourEvent, TourPick } from './tourEvents'

/** What the visitor has done since the step started. */
export type StepProgress = {
  heardBeat: boolean
  hasSteered: boolean
  picks: ReadonlySet<TourPick>
  /** Every effect switched on, also when it is off again. */
  effectsTried: ReadonlySet<EffectSwitchKey>
}

export const NO_PROGRESS: StepProgress = { heardBeat: false, hasSteered: false, picks: new Set(), effectsTried: new Set() }

export const withEvent = (progress: StepProgress, event: TourEvent): StepProgress => {
  switch (event.type) {
  case 'beat':
    return progress.heardBeat ? progress : { ...progress, heardBeat: true }
  case 'steer':
    return progress.hasSteered ? progress : { ...progress, hasSteered: true }
  case 'pick':
    return progress.picks.has(event.pick) ? progress : { ...progress, picks: new Set([...progress.picks, event.pick]) }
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

export type TourStep = {
  id: TourStepId
  name: string
  /** What the eye says, a line per beat. Drafts, until the steps get their own copy (M3.2 and M3.3 in docs/prd/onboarding.md). */
  lines: readonly [string, ...string[]]
  /** The layer being worked on: at full strength, with the others dimmed behind it. */
  layer?: LayerType
  /** Whether the task is done. A step without one only ends with Next. */
  isDone?: (state: StepState) => boolean
  /** Done, it still waits for Next instead of moving on by itself. */
  waitsForNext?: boolean
}

const EFFECTS_TO_TRY = 2

const layerStep = (layer: LayerType, picks: readonly TourPick[]): Pick<TourStep, 'id' | 'layer' | 'isDone'> => ({
  id: layer,
  layer,
  isDone: (state) => state.isLayerOn(layer) && picks.some((pick) => state.picks.has(pick)),
})

export const TOUR_STEPS: readonly TourStep[] = [
  // Only an open microphone can bring a beat, also one allowed on an earlier visit, which has no outcome to wait for. A refusal since then rules it out.
  { id: 'sound', name: 'Sound', lines: ['Play something. I see what you hear.'], isDone: ({ heardBeat, mic }) => heardBeat && (mic === null || mic === 'granted') },
  { ...layerStep('fractal', ['shape']), name: 'Fractal', lines: ['Wake the Fractal, then choose the shape that calls to you.'] },
  { ...layerStep('orbit', ['sprite']), name: 'Orbit', lines: ['Set the Orbit turning, then choose what travels in it.'] },
  { ...layerStep('logo', ['logo']), name: 'Logo', lines: ['Every vision has a mark at its center. Keep mine, or choose another.'] },
  { ...layerStep('video', ['clip', 'camera']), name: 'Video', lines: ['Open a window behind it all. Choose a clip, or step inside with your camera.'] },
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
