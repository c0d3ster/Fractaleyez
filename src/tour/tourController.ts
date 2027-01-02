import type { LayerType } from '../config/configDefaults'
import type { TrackEvent } from '../analytics'
import type { MicOutcome, TourEvent, TourEvents } from './tourEvents'
import type { TourUnlock } from './tourUnlock'
import { NO_PROGRESS, type StepProgress, TOUR_STEPS, type TourStep, type TourStepId, withEvent } from './tourSteps'

/** Set once this browser has started a tour. */
export const TOUR_TAKEN_KEY = 'tourTaken'

/**
 * idle: no tour. active: on a step. skipped: over early, the eye's parting line is up until `dismiss`. closing: past the last step, the eye
 * shows where the saved look and the account are until `finishClosing`. bowOut: it says goodbye and goes back into the logo until
 * `finishBowOut`. done: free play after that.
 */
export type TourStatus = 'idle' | 'active' | 'skipped' | 'closing' | 'bowOut' | 'done'

export type TourSnapshot = {
  status: TourStatus
  stepIndex: number
  step: TourStep
  /** Which of the step's parts it is on. */
  beat: number
  isStepDone: boolean
  /** What was done since the step started. */
  progress: StepProgress
  /** The last answer to a microphone request on this page. */
  mic: MicOutcome | null
  /** Counts the starts, so a restart shows even when the step stays the first. */
  run: number
  /** Whether this browser had never started a tour before this one. A replay never is. */
  isFirstTour: boolean
  /** Picked back up after a reload (`resume`), on the look the visitor had made, instead of started from the first step. */
  isResumed: boolean
  /** From the closing on: whether the look is in an account. */
  isSaved: boolean
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

export type TourControllerDeps = {
  /** Null where the browser blocks it: then only this page's own tours are known. */
  storage: StorageLike | null
  isLayerOn: (layer: LayerType) => boolean
  /** How the last request for the microphone ended, also one from before this was made. */
  readMic?: () => MicOutcome | null
  /** Has every premium option open while a tour is on. */
  unlock?: Pick<TourUnlock, 'set'>
  /** What the visitor does, listened to only while a step is up. */
  events?: Pick<TourEvents, 'subscribe'>
  /** Reports how far visitors get. */
  track?: TrackEvent
}

/**
 * Where the tour is. It draws nothing and changes no config: the guide (TourGuide) and the layers (TourLayers) follow its snapshot. The one
 * thing it sets itself is the premium options' unlock.
 */
export class TourController {
  private readonly listeners = new Set<() => void>()
  private snapshot: TourSnapshot
  private stopEvents: (() => void) | null = null

  constructor(private readonly deps: TourControllerDeps) {
    this.snapshot = { status: 'idle', stepIndex: 0, step: this.stepAt(0), beat: 0, isStepDone: false, progress: NO_PROGRESS, mic: null, run: 0, isFirstTour: false, isResumed: false, isSaved: false }
  }

  get stepCount(): number {
    return TOUR_STEPS.length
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
    this.enterStep(0, { status: 'active', run: this.snapshot.run + 1, isFirstTour, isResumed: false, mic: this.deps.readMic?.() ?? this.snapshot.mic })
  }

  /**
   * Goes on with the tour a reload cut off, from the start of the step it was on. Only on a page that has had no tour yet. False when
   * there is one, or the tour has no such step (it was kept by another version). Nothing is reported: the start and the step already were.
   */
  resume = (stepId: TourStepId, isFirstTour: boolean): boolean => {
    const stepIndex = TOUR_STEPS.findIndex(({ id }) => id === stepId)
    const { status, run } = this.snapshot
    if (status !== 'idle' || run > 0 || stepIndex === -1) return false
    this.enterStep(stepIndex, { status: 'active', run: run + 1, isFirstTour, isResumed: true, mic: this.deps.readMic?.() ?? this.snapshot.mic }, false)
    return true
  }

  /** The next step, or the closing after the last one. A part that is only read (the layers step's) goes on to the step's next one first. */
  next = (): void => {
    const { status, stepIndex, step: { parts }, beat } = this.snapshot
    if (status !== 'active') return
    if (parts[beat]?.isOver === undefined && beat + 1 < parts.length) {
      this.update({ beat: beat + 1 })
      return
    }
    this.trackLeaving()
    this.nextStep(stepIndex)
  }

  /** Has the step ask for another of its parts (`wantedBeat`). */
  showPart = (beat: number): void => {
    const { status, step: { parts }, beat: current } = this.snapshot
    if (status === 'active' && beat !== current && beat in parts) this.update({ beat })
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
    this.finishClosing()
    this.finishBowOut()
  }

  /** The parting line was read. */
  dismiss = (): void => {
    if (this.snapshot.status === 'skipped') this.update({ status: 'idle' })
  }

  /**
   * The look from the save step is in an account. On that step this ends the tour, and a sign-up from the
   * closing starts that over. `bowsOut` is for a sign-up that left the page and came
   * back to one with no tour on it: the eye still says goodbye there. A page that ran a tour has had its ending, so a save that lands later
   * says no second goodbye.
   */
  finishSave = (bowsOut: boolean): void => {
    const { status, step, run, isSaved } = this.snapshot
    if (status === 'closing' && !isSaved) {
      this.close(true)
      return
    }
    const isOnSaveStep = status === 'active' && step.id === 'save'
    if (!isOnSaveStep && !(bowsOut && status === 'idle' && run === 0)) return
    this.deps.track?.({ name: 'Tour step completed', step: 'save', ...(isOnSaveStep && { run: this.runKind() }) })
    this.close(true)
  }

  /** Everything was shown: the eye says goodbye. */
  finishClosing = (): void => {
    if (this.snapshot.status === 'closing') this.update({ status: 'bowOut' })
  }

  /** The eye is back in the logo. */
  finishBowOut = (): void => {
    if (this.snapshot.status === 'bowOut') this.update({ status: 'done' })
  }

  handle = (event: TourEvent): void => {
    if (event.type === 'mic' && event.outcome !== this.snapshot.mic) this.update({ mic: event.outcome })
    const { status, step, isStepDone: wasDone, mic } = this.snapshot
    if (status !== 'active') return
    const progress = withEvent(this.snapshot.progress, event)
    // A step that is done stays done.
    const isStepDone = wasDone || (step.isDone?.({ ...progress, mic, isLayerOn: this.deps.isLayerOn }) ?? false)
    if (isStepDone === wasDone && progress === this.snapshot.progress) return
    if (!wasDone && isStepDone) this.deps.track?.({ name: 'Tour step completed', step: step.id, run: this.runKind() })
    this.update({ progress, isStepDone })
  }

  private runKind = (): 'first' | 'replay' => (this.snapshot.isFirstTour ? 'first' : 'replay')

  /** Next to another step. One that is done was reported as it got done. */
  private trackLeaving = (): void => {
    const { step, isStepDone } = this.snapshot
    if (isStepDone) return
    const at = { step: step.id, run: this.runKind() }
    if (step.id === 'save') this.deps.track?.({ name: 'Tour step skipped', how: 'not now', ...at })
    else if (step.isDone) this.deps.track?.({ name: 'Tour step skipped', how: 'next', ...at })
    else this.deps.track?.({ name: 'Tour step completed', ...at })
  }

  private nextStep = (stepIndex: number): void => {
    if (stepIndex + 1 < TOUR_STEPS.length) this.enterStep(stepIndex + 1)
    else this.close(false)
  }

  /** Nothing of the last step is left behind it. */
  private close = (isSaved: boolean): void => this.enterStep(0, { status: 'closing', isSaved })

  private enterStep = (stepIndex: number, changes: Partial<TourSnapshot> = {}, isReported = true): void => {
    this.update({ ...changes, stepIndex, step: this.stepAt(stepIndex), beat: 0, isStepDone: false, progress: NO_PROGRESS })
    const { status, step } = this.snapshot
    if (status === 'active' && isReported) this.deps.track?.({ name: 'Tour step reached', step: step.id, run: this.runKind() })
  }

  private stepAt = (index: number): TourStep => {
    const step = TOUR_STEPS[index]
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
    this.deps.unlock?.set(isActive)
    if (isActive) {
      this.stopEvents ??= this.deps.events?.subscribe(this.handle) ?? null
    } else {
      this.stopEvents?.()
      this.stopEvents = null
    }
    ;[...this.listeners].forEach((listener) => listener())
  }
}
