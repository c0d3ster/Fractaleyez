import type { LayerType } from '../config/configDefaults'
import type { TrackEvent } from './analytics'
import type { MicOutcome, TourEvent, TourEvents, TourPick } from './tourEvents'
import type { TourUnlock } from './tourUnlock'
import { hasTriedEffects, NO_PROGRESS, type StepProgress, TOUR_STEPS, type TourStep, withEvent } from './tourSteps'

/** Set once this browser has started a tour. */
export const TOUR_TAKEN_KEY = 'tourTaken'

/**
 * idle: no tour. active: on a step. skipped: over early, the eye's parting line is up until `dismiss`. bowOut: past the last step, the eye
 * says goodbye and goes back into the logo until `finishBowOut`. done: free play after that.
 */
export type TourStatus = 'idle' | 'active' | 'skipped' | 'bowOut' | 'done'

export type TourSnapshot = {
  status: TourStatus
  stepIndex: number
  step: TourStep
  /** Which of the step's lines it is on. */
  beat: number
  isStepDone: boolean
  /** What was picked since the step started. */
  picks: ReadonlySet<TourPick>
  /** Whether enough effects were tried during the step. */
  hasTriedEffects: boolean
  lastEffect: StepProgress['lastEffect']
  /** The last answer to a microphone request on this page. */
  mic: MicOutcome | null
  /** Counts the starts, so a restart shows even when the step stays the first. */
  run: number
  /** Whether this browser had never started a tour before this one. A replay never is. */
  isFirstTour: boolean
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

export type TourControllerDeps = {
  /** Null where the browser blocks it: then only this page's own tours are known. */
  storage: StorageLike | null
  isLayerOn: (layer: LayerType) => boolean
  /** How the last request for the microphone ended, also one from before this was made. */
  readMic?: () => MicOutcome | null
  /** Has every Type open while a first tour is on. */
  unlock?: Pick<TourUnlock, 'set'>
  /** What the visitor does, listened to only while a step is up. */
  events?: Pick<TourEvents, 'subscribe'>
  /** Reports how far visitors get. */
  track?: TrackEvent
  steps?: readonly TourStep[]
}

/**
 * Where the tour is. It draws nothing and changes no config: the guide (TourGuide) and the layers (TourLayers) follow its snapshot. The one
 * thing it sets itself is the Types' unlock.
 */
export class TourController {
  private readonly steps: readonly TourStep[]
  private readonly listeners = new Set<() => void>()
  private progress: StepProgress = NO_PROGRESS
  private snapshot: TourSnapshot
  private stopEvents: (() => void) | null = null

  constructor(private readonly deps: TourControllerDeps) {
    this.steps = deps.steps ?? TOUR_STEPS
    this.snapshot = { status: 'idle', stepIndex: 0, step: this.stepAt(0), beat: 0, isStepDone: false, picks: NO_PROGRESS.picks, hasTriedEffects: false, lastEffect: null, mic: null, run: 0, isFirstTour: false }
  }

  get stepCount(): number {
    return this.steps.length
  }

  /** The same object until something changes. */
  getSnapshot = (): TourSnapshot => this.snapshot

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Starts at the first step, whatever was going on. */
  restart = (): void => {
    const isFirstTour = this.recordStart()
    this.deps.track?.({ name: 'Tour started', run: isFirstTour ? 'first' : 'replay' })
    this.enterStep(0, { status: 'active', run: this.snapshot.run + 1, isFirstTour, mic: this.deps.readMic?.() ?? this.snapshot.mic })
  }

  /** The next beat, the next step after the last beat, or the bow out after the last step. */
  next = (): void => {
    const { status, stepIndex, step, beat } = this.snapshot
    if (status !== 'active') return
    if (beat + 1 < step.lines.length) {
      this.update({ beat: beat + 1 })
      return
    }
    this.trackLeaving()
    this.nextStep(stepIndex)
  }

  /** Ends the tour early, or turns it down before it started (the welcome). */
  skip = (): void => {
    const { status, step } = this.snapshot
    if (status !== 'active' && status !== 'idle') return
    this.deps.track?.({ name: 'Tour step skipped', how: 'skip tour', ...(status === 'active' ? { step: step.id, run: this.runKind() } : { step: 'welcome' }) })
    this.update({ status: 'skipped' })
  }

  /** There is no guide to lead it: ends it wherever it is, with no parting line. Not the visitor's choice, so it isn't reported as one. */
  giveUp = (): void => {
    if (this.snapshot.status === 'active') this.update({ status: 'skipped' })
    this.dismiss()
    this.finishBowOut()
  }

  /** The parting line was read. */
  dismiss = (): void => {
    if (this.snapshot.status === 'skipped') this.update({ status: 'idle' })
  }

  /**
   * The look from the save step is in an account. On that step this ends the tour. `bowsOut` is for a sign-up that left the page and came
   * back to one with no tour on it: the eye still says goodbye there. A page that ran a tour has had its ending, so a save that lands later
   * says no second goodbye.
   */
  finishSave = (bowsOut: boolean): void => {
    const { status, step, run } = this.snapshot
    const isOnSaveStep = status === 'active' && step.id === 'save'
    if (!isOnSaveStep && !(bowsOut && status === 'idle' && run === 0)) return
    this.deps.track?.({ name: 'Tour step completed', step: 'save', ...(isOnSaveStep && { run: this.runKind() }) })
    this.bowOut()
  }

  /** The eye is back in the logo. */
  finishBowOut = (): void => {
    if (this.snapshot.status === 'bowOut') this.update({ status: 'done' })
  }

  handle = (event: TourEvent): void => {
    if (event.type === 'mic' && event.outcome !== this.snapshot.mic) this.update({ mic: event.outcome })
    const { status, step, isStepDone, mic } = this.snapshot
    // A step that is done stays done; another effect is still told about while it is up.
    if (status !== 'active' || (isStepDone && event.type !== 'effect')) return
    this.progress = withEvent(this.progress, event)
    const { picks, lastEffect } = this.progress
    const isDone = isStepDone || (step.isDone?.({ ...this.progress, mic, isLayerOn: this.deps.isLayerOn }) ?? false)
    const { snapshot } = this
    if (isDone === snapshot.isStepDone && picks === snapshot.picks && lastEffect === snapshot.lastEffect) return
    if (isDone && !isStepDone) this.deps.track?.({ name: 'Tour step completed', step: step.id, run: this.runKind() })
    this.update({ picks, lastEffect, hasTriedEffects: hasTriedEffects(this.progress), isStepDone: isDone })
  }

  private runKind = (): 'first' | 'replay' => (this.snapshot.isFirstTour ? 'first' : 'replay')

  /** Next on a step's last beat. One that is done was reported as it got done. */
  private trackLeaving = (): void => {
    const { step, isStepDone } = this.snapshot
    if (isStepDone) return
    const at = { step: step.id, run: this.runKind() }
    if (step.id === 'save') this.deps.track?.({ name: 'Tour step skipped', how: 'not now', ...at })
    else if (step.isDone) this.deps.track?.({ name: 'Tour step skipped', how: 'next', ...at })
    else this.deps.track?.({ name: 'Tour step completed', ...at })
  }

  private nextStep = (stepIndex: number): void => {
    if (stepIndex + 1 < this.steps.length) this.enterStep(stepIndex + 1)
    else this.bowOut()
  }

  /** Nothing of the last step is left behind it. */
  private bowOut = (): void => this.enterStep(0, { status: 'bowOut' })

  private enterStep = (stepIndex: number, changes: Partial<TourSnapshot> = {}): void => {
    this.progress = NO_PROGRESS
    this.update({ ...changes, stepIndex, step: this.stepAt(stepIndex), beat: 0, isStepDone: false, picks: NO_PROGRESS.picks, hasTriedEffects: false, lastEffect: null })
    const { status, step } = this.snapshot
    if (status === 'active') this.deps.track?.({ name: 'Tour step reached', step: step.id, run: this.runKind() })
  }

  private stepAt = (index: number): TourStep => {
    const step = this.steps[index]
    if (!step) throw new Error(`The tour has no step ${index}`)
    return step
  }

  /** Remembers this start. Returns whether it is the first: recorded at the start, so a tour left halfway counts too. */
  private recordStart = (): boolean => {
    if (this.snapshot.run > 0) return false
    try {
      const isFirst = this.deps.storage?.getItem(TOUR_TAKEN_KEY) == null
      this.deps.storage?.setItem(TOUR_TAKEN_KEY, '1')
      return isFirst
    } catch {
      return true
    }
  }

  private update = (changes: Partial<TourSnapshot>): void => {
    this.snapshot = { ...this.snapshot, ...changes }
    // From the start through the save step: skipping it and getting past its end both leave 'active'.
    const isActive = this.snapshot.status === 'active'
    this.deps.unlock?.set(isActive && this.snapshot.isFirstTour)
    if (isActive) {
      this.stopEvents ??= this.deps.events?.subscribe(this.handle) ?? null
    } else {
      this.stopEvents?.()
      this.stopEvents = null
    }
    ;[...this.listeners].forEach((listener) => listener())
  }
}
