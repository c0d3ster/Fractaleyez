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

/** With what the event adds, or the same object when that is nothing. */
export const withEvent = (progress: StepProgress, event: TourEvent): StepProgress => {
  switch (event.type) {
  case 'beat':
    return progress.heardBeat ? progress : { ...progress, heardBeat: true }
  case 'steer':
    return progress.hasSteered ? progress : { ...progress, hasSteered: true }
  case 'camera':
    return progress.isCameraLive === event.isLive ? progress : { ...progress, isCameraLive: event.isLive }
  case 'pick': {
    const picks = progress.picks.has(event.pick) ? progress.picks : withPick(progress.picks, event.pick)
    const lastEffect = event.pick === 'palette' ? null : progress.lastEffect
    return picks === progress.picks && lastEffect === progress.lastEffect ? progress : { ...progress, picks, lastEffect }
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

/** One thing a step asks for. It is followed by the next one as soon as it was done, or with Next when it is only there to be read. */
export type StepPart = {
  /** What the eye says while it is up. Drafts, to be replaced (docs/prd/onboarding.md). */
  line: string
  /** A smaller line under it. */
  hint?: string
  /** Added to the hint while the logo is on. */
  logoHint?: string
  /** What differs on a phone. */
  onPhone?: { line?: string; hint?: string }
  /** The control to point at, in a step about a layer. The others have theirs in `menu`. */
  target?: TourTarget
  /** The layer's sub-tab it is under, where that menu has one. */
  subTabs?: Partial<Record<TourShell, LayerSubTab>>
  /** Whether it was done. Without this it is only read. */
  isOver?: (progress: StepProgress) => boolean
  /** Something more to try, offered once the step's task is done. The step doesn't need it. */
  isExtra?: boolean
  /** Only offered while there is somebody in the Video to find. */
  needsPeople?: boolean
  /** Left out while this is off, since the control isn't there. */
  flag?: FeatureFlag
  /** Has no hint while this is off, since what it is about isn't there. */
  hintFlag?: FeatureFlag
}

/** What the tour opens: a section of the sidebar, or a page of the menu sheet. */
export type MenuPage = 'layers' | 'user' | 'color' | 'effects' | LayerType

/** Where a step that isn't about one layer is in the menu. */
export type StepMenu = {
  /** Opened when the step gets here. Without one the menu is left as it is. */
  page?: MenuPage
  target: TourTarget
  /** What does the same as the target, for a visitor who is there instead: the menu sheet's own controls, when the step is on the dock. */
  orElse?: readonly TourTarget[]
  /** The way back to the target, best first, for a visitor who closed the menu or went somewhere else in it. */
  wayBack: readonly TourTarget[]
  /** Closes the phone's menu sheet as the part starts: it is done on the dock, with the whole visual in view. */
  closesSheet?: boolean
  /** What the menu calls the page. */
  label?: string
  /** A smaller line under the hint, while the target can be seen. */
  note?: string
}

export type MenuInput = {
  shell: TourShell
  /** Which of the step's parts it is on. */
  beat: number
  /** The layer in front of the others that are on, or null without layers. */
  frontLayer: LayerType | null
}

export type TourStep = {
  id: TourStepId
  name: string
  /** What it asks for, in order. */
  parts: readonly [StepPart, ...StepPart[]]
  /** The layer being worked on: at full strength, with the others dimmed behind it. */
  layer?: LayerType
  /** Where in the menu it is, for a step without a `layer`. Null where it isn't in one. */
  menu?: (input: MenuInput) => StepMenu | null
  /** Closes the phone's menu sheet as it starts: an open one pauses the gestures. */
  closesSheet?: boolean
  /** Puts on the clip with somebody in it as it starts. */
  showsPerson?: boolean
  /** Switches every effect off as it starts, so each one turned on shows what it does alone. */
  clearsEffects?: boolean
  /** The main button on the last part, when it isn't "Next". */
  lastLabel?: string
  /** Whether the task is done. A step without one only ends with Next. */
  isDone?: (state: StepState) => boolean
  /** Next only shows once it is done. */
  waitsForTask?: boolean
  /** Moves on by itself, once it is done and the visitor has let go for this long. Every other step stays until Next. */
  movesOnAfterMs?: number
}

const EFFECTS_TO_TRY = 2

const hasTriedEffects = ({ effectsTried }: StepProgress): boolean => effectsTried.size >= EFFECTS_TO_TRY

const hasPicked = (...wanted: readonly TourPick[]) => ({ picks }: StepProgress): boolean => wanted.some((pick) => picks.has(pick))

/**
 * The list of layers, and on a phone's second part the page of the front one, which has its blend picker. A phone's last part, turning
 * layers on and off, is on the dock with the sheet closed, so the visual shows what each one adds.
 */
const layersMenu = ({ shell, beat, frontLayer }: MenuInput): StepMenu => {
  if (shell === 'sidebar') return { page: 'layers', target: 'layers', wayBack: ['sidebar-tab'], label: 'Layers' }
  if (beat === 2) return { target: 'dock-layers', orElse: ['layers'], wayBack: ['menu-layers'], closesSheet: true, label: 'Layers' }
  const wayBack = ['menu-layers', 'dock-menu'] as const
  return beat === 1 && frontLayer
    ? { page: frontLayer, target: `blend-${frontLayer}`, wayBack: [`layer-${frontLayer}`, ...wayBack], label: 'Layers' }
    : { page: 'layers', target: 'layers', wayBack, label: 'Layers' }
}

/** The effects, then the palettes. */
const effectsMenu = ({ shell, beat }: MenuInput): StepMenu => {
  const isSidebar = shell === 'sidebar'
  if (beat === 1) {
    return {
      page: 'color',
      target: 'palettes',
      wayBack: ['section-color', ...(isSidebar ? ['sidebar-tab'] as const : ['menu-color', 'menu-layers', 'dock-menu'] as const)],
      label: 'Color',
    }
  }
  if (isSidebar) return { page: 'effects', target: 'effects', wayBack: ['section-effects', 'sidebar-tab'], label: 'Effects' }
  // On a phone the dock's effect buttons, with the sheet closed: the sheet would cover what each effect does.
  return { target: 'dock-effects', orElse: ['effects'], wayBack: ['menu-effects', 'menu-layers'], closesSheet: true, label: 'Effects' }
}

/** On desktop the camera pad, which moves along. A phone's sheet would be over the visual. */
const steeringMenu = ({ shell }: MenuInput): StepMenu | null =>
  shell === 'sidebar'
    ? { page: 'user', target: 'camera-pad', wayBack: ['section-user', 'sidebar-tab'], label: 'User', note: 'The dot shows where you are.' }
    : null

const layerStep = (layer: LayerType, isPickMade: (progress: StepProgress) => boolean): Pick<TourStep, 'id' | 'layer' | 'isDone'> => ({
  id: layer,
  layer,
  isDone: (state) => state.isLayerOn(layer) && isPickMade(state),
})

// A shape of their own is a shape too.
const hasShape = hasPicked('shape', 'glide')
// Choosing the camera is not enough: it may be blocked.
const hasVideo = (progress: StepProgress): boolean => hasPicked('clip')(progress) || (hasPicked('camera')(progress) && progress.isCameraLive)

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'sound',
    name: 'Sound',
    parts: [{ line: 'Play something. I see what you hear.' }],
    // Only an open microphone can bring a beat, also one allowed on an earlier visit, which has no outcome to wait for. A refusal since then rules it out.
    isDone: ({ heardBeat, mic }) => heardBeat && (mic === null || mic === 'granted'),
    // The first beat can be heard the moment the eye shows, so its line stays long enough to be read.
    movesOnAfterMs: 3000,
  },
  {
    ...layerStep('fractal', hasShape),
    name: 'Fractal',
    parts: [
      { line: 'Pick a Type that calls to you.', target: 'types-fractal', subTabs: { sheet: 'type' }, isOver: hasPicked('fractalType'), flag: 'fractalTypes' },
      { line: 'Now pick a shape.', target: 'shapes', subTabs: { sheet: 'shape' }, isOver: hasShape },
      { line: 'Drag Morph to glide between shapes, or drag in the pad to find your own.', target: 'morph', subTabs: { sheet: 'shape' }, isOver: hasPicked('glide'), isExtra: true },
    ],
  },
  {
    ...layerStep('orbit', hasPicked('knob')),
    name: 'Orbit',
    parts: [
      { line: 'Pick a Type for your orbit.', target: 'types-orbit', subTabs: { sheet: 'shape' }, isOver: hasPicked('orbitType'), flag: 'orbitTypes' },
      // Not the sprites: at the default size nobody can tell one from another. The logo step is where a picture is chosen.
      { line: 'Now turn a knob and see what it does. Each Type reads them its own way.', target: 'knobs', subTabs: { sidebar: 'shape', sheet: 'shape' }, isOver: hasPicked('knob') },
    ],
  },
  {
    ...layerStep('logo', hasPicked('logoType')),
    name: 'Logo',
    parts: [
      {
        line: 'This eye can stay with you, or show me a mark of your own.',
        hint: 'Upload your own under Yours.',
        target: 'logo-images',
        subTabs: { sidebar: 'image', sheet: 'image' },
        isOver: hasPicked('logo'),
      },
      { line: 'Now give it a Type: still, endlessly zooming, or blooming into copies.', target: 'types-logo', isOver: hasPicked('logoType') },
    ],
  },
  {
    ...layerStep('video', hasVideo),
    name: 'Video',
    // First what a clip of the visitor's own choice may have nobody for.
    showsPerson: true,
    parts: [
      // The Video's own button: it is in view in both menus, and its layer is the one that isn't dimmed.
      {
        line: 'There\'s someone in here. Try playing a layer only on them.',
        hint: 'Every layer has this button. The People tab has effects for their outline.',
        target: 'region-video',
        isOver: hasPicked('region'),
        needsPeople: true,
        flag: 'peopleRegions',
        hintFlag: 'peopleEffects',
      },
      {
        line: 'Now choose what moves behind everything. Or turn the camera on and step inside the visual yourself.',
        target: 'clips',
        subTabs: { sidebar: 'clips', sheet: 'clips' },
        isOver: hasVideo,
      },
    ],
  },
  {
    id: 'layers',
    name: 'Layers',
    parts: [
      { line: 'Your layers stack front to back. Drag to change the order.' },
      { line: 'Each has its own strength and blend. Turn one down to let the ones behind show through.' },
      {
        line: 'Fractal and orbit can crowd each other and the video. Keep what feels right, then we\'ll make it move.',
        onPhone: { hint: 'Tap a layer\'s icon to turn it on or off.' },
      },
    ],
    menu: layersMenu,
    lastLabel: 'Looks right',
  },
  {
    id: 'effects',
    name: 'Effects',
    parts: [
      {
        line: 'Turn on two effects, one at a time. Hover one to see what it does.',
        onPhone: { line: 'Tap one to wake it and I\'ll tell you what it does.' },
        isOver: hasTriedEffects,
      },
      { line: 'Now pick a palette.', isOver: hasPicked('palette') },
    ],
    menu: effectsMenu,
    clearsEffects: true,
    isDone: (state) => hasTriedEffects(state) && hasPicked('palette')(state),
  },
  {
    id: 'steering',
    name: 'Steering',
    parts: [{
      line: 'Now you steer. Go where your eye wants to go.',
      hint: 'Click or drag on the visual, or use the arrow keys. Scroll to zoom.',
      logoHint: 'You can drag the logo too.',
      onPhone: { hint: 'Tap or drag to steer. Drag two fingers for speed, pinch to zoom.' },
    }],
    menu: steeringMenu,
    closesSheet: true,
    isDone: ({ hasSteered }) => hasSteered,
    waitsForTask: true,
    // Moving on at the first touch would leave them wondering what happened.
    movesOnAfterMs: 3000,
  },
  // Its line and buttons depend on the device (setupStep.ts).
  {
    id: 'setup',
    name: 'Setup',
    parts: [{ line: 'The best way to run me: menu on a second screen, the visual whole on the big one.' }],
    menu: () => ({ target: 'popout', wayBack: [] }),
  },
  // Its name field and buttons are the guide's (useSaveStep.tsx).
  {
    id: 'save',
    name: 'Save',
    parts: [{
      line: 'Save the visual your third eye made.',
      hint: 'It starts outside any pack. Packs group presets, and you can put it in one later by saving it again with a pack name.',
    }],
    closesSheet: true,
  },
]

/** The steps without what isn't released on this page. */
export const withFlags = (steps: readonly TourStep[], isEnabled: (flag: FeatureFlag) => boolean): readonly TourStep[] =>
  steps.map((step) => {
    const isOff = (flag: FeatureFlag | undefined): boolean => flag !== undefined && !isEnabled(flag)
    const [first, ...rest] = step.parts
      .filter(({ flag }) => !isOff(flag))
      .map((part) => (isOff(part.hintFlag) ? { ...part, hint: undefined } : part))
    return first ? { ...step, parts: [first, ...rest] } : step
  })
