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
  /** The effect switched last, on or off, until a palette is picked. A new object each time. */
  lastEffect: { effect: EffectSwitchKey } | null
}

export const NO_PROGRESS: StepProgress = { heardBeat: false, hasSteered: false, isCameraLive: false, picks: new Set(), effectsTried: new Set(), lastEffect: null }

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
    return {
      ...progress,
      picks: progress.picks.has(event.pick) ? progress.picks : withPick(progress.picks, event.pick),
      lastEffect: event.pick === 'palette' ? null : progress.lastEffect,
    }
  case 'effect':
    return {
      ...progress,
      effectsTried: event.on ? new Set([...progress.effectsTried, event.effect]) : progress.effectsTried,
      lastEffect: { effect: event.effect },
    }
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

/** What the tour opens: a section of the sidebar, or a page of the menu sheet. */
export type MenuPage = 'layers' | 'color' | 'effects' | LayerType

/** Where a step that isn't about one layer is in the menu. */
export type StepMenu = {
  /** Opened when the step gets here. Without one the menu is left as it is. */
  page?: MenuPage
  target: TourTarget
  /** The way back to the target, best first, for a visitor who closed the menu or went somewhere else in it. */
  wayBack: readonly TourTarget[]
  /** What the menu calls the page. */
  label?: string
  /** What the eye says here, in place of the step's line. */
  line?: string
}

export type MenuInput = {
  shell: TourShell
  beat: number
  /** Whether enough effects were tried. */
  hasTriedEffects: boolean
  /** The layer in front of the others that are on, or null without layers. */
  frontLayer: LayerType | null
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
  /** What differs on a phone. As many lines as `lines`. */
  onPhone?: Partial<Pick<TourStep, 'lines' | 'hint'>>
  /** What a replay says instead, on every device. As many lines as `lines`. */
  onReplay?: Pick<TourStep, 'lines'>
  /** Where in the menu it is, for a step without a `layer`. */
  menu?: (input: MenuInput) => StepMenu
  /** Closes the phone's menu sheet as it starts: an open one pauses the gestures. */
  closesSheet?: boolean
  /** Switches every effect off as it starts, so each one turned on shows what it does alone. */
  clearsEffects?: boolean
  /** The main button on the last beat, when it isn't "Next". */
  lastLabel?: string
  /** Whether the task is done. A step without one only ends with Next. */
  isDone?: (state: StepState) => boolean
  /** Next only shows once it is done, and it waits for it instead of moving on by itself. */
  waitsForNext?: boolean
  /** The same, only once one of these was picked. */
  waitsAfter?: readonly TourPick[]
}

const EFFECTS_TO_TRY = 2

export const hasTriedEffects = ({ effectsTried }: Pick<StepProgress, 'effectsTried'>): boolean => effectsTried.size >= EFFECTS_TO_TRY

/** The list of layers, and on a phone's second beat the page of the front one, which has its blend picker. */
const layersMenu = ({ shell, beat, frontLayer }: MenuInput): StepMenu => {
  if (shell === 'sidebar') return { page: 'layers', target: 'layers', wayBack: ['sidebar-tab'], label: 'Layers' }
  const wayBack = ['menu-layers', 'dock-menu'] as const
  return beat === 1 && frontLayer
    ? { page: frontLayer, target: `blend-${frontLayer}`, wayBack: [`layer-${frontLayer}`, ...wayBack], label: 'Layers' }
    : { page: 'layers', target: 'layers', wayBack, label: 'Layers' }
}

/** The effects, then the palettes. */
const effectsMenu = ({ shell, hasTriedEffects: isNext }: MenuInput): StepMenu => {
  const isSidebar = shell === 'sidebar'
  if (isNext) {
    return {
      page: 'color',
      target: 'palettes',
      wayBack: ['section-color', ...(isSidebar ? ['sidebar-tab'] as const : ['menu-color', 'menu-layers', 'dock-menu'] as const)],
      label: 'Color',
      line: 'Now pick the colors they wear.',
    }
  }
  // With the sheet closed the dock's own effect buttons do as well, so nothing leads back to it.
  return { page: 'effects', target: 'effects', wayBack: ['section-effects', ...(isSidebar ? ['sidebar-tab'] as const : ['menu-effects', 'menu-layers'] as const)], label: 'Effects' }
}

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
    // Only the first tour opens them.
    onReplay: { lines: ['Each Type is a world of its own. Try one that calls to you.'] },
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
      'Your layers stack front to back. Drag to change the order.',
      'Each has its own strength and blend. Turn one down to let the ones behind show through.',
      'Fractal and orbit can crowd each other and the video. Keep what feels right, then we\'ll make it move.',
    ],
    menu: layersMenu,
    lastLabel: 'Looks right',
  },
  {
    id: 'effects',
    name: 'Effects',
    lines: ['Turn them on one at a time and watch what each does. Hover one to hear what it is.'],
    onPhone: { lines: ['Tap one to wake it and I\'ll tell you what it does.'] },
    menu: effectsMenu,
    clearsEffects: true,
    isDone: (state) => hasTriedEffects(state) && state.picks.has('palette'),
  },
  // Moving on at the first touch would leave them wondering what happened.
  {
    id: 'steering',
    name: 'Steering',
    lines: ['Now you steer. Go where your eye wants to go.'],
    hint: 'Click or drag on the visual, or use the arrow keys. Scroll to zoom.',
    onPhone: { hint: 'Tap or drag to steer. Drag two fingers for speed, pinch to zoom.' },
    closesSheet: true,
    isDone: ({ hasSteered }) => hasSteered,
    waitsForNext: true,
  },
  // Its line and buttons depend on the device (setupStep.ts).
  {
    id: 'setup',
    name: 'Setup',
    lines: ['The best way to run me: menu on a second screen, the visual whole on the big one.'],
    menu: () => ({ target: 'popout', wayBack: [] }),
  },
  // Its name field and buttons are the guide's (useSaveStep.tsx).
  { id: 'save', name: 'Save', lines: ['Save the visual your third eye made.'], closesSheet: true },
]
