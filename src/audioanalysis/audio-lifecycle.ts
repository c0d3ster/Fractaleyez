// Starts and keeps the sound going (both shells; the drawing pause is mobile only). `start` asks for the microphone and resumes the context at load. Only when
// that does not get running sound (iOS Safari can hold the context suspended until a tap, or the request fails for want of a gesture)
// does the tap hint show, and the next tap resumes the context and opens the microphone in the same handler. A denied microphone is asked for again on the next tap, on return to the page and when the
// browser's permission changes; a locked phone or a background tab pauses the drawing and picks the sound back up on return.
// On a first visit nothing is asked at load: until `request` runs from a click (or `start`), no path connects, resumes the context or shows a hint.

import type { MicAnswer } from '../tour/analytics'

/** The sound hint: tap to start the sound, sound blocked in the browser settings, or nothing (shown as text, then a mute icon; see sound-hint.ts). */
export type SoundHint = 'tap' | 'blocked' | null

/** The parts of an AudioContext used here. `state` is a string because iOS adds `interrupted` (a call, Siri, the lock screen). */
export type LifecycleContext = {
  readonly state: string
  resume: () => Promise<void>
  addEventListener: (type: 'statechange', listener: () => void) => void
}

type MicTrack = { readonly readyState: string; addEventListener: (type: 'ended', listener: () => void) => void }

/** The microphone's source node, as far as this module reads it. */
export type LifecycleMic = { mediaStream: { getAudioTracks: () => MicTrack[] } }

/** A `PermissionStatus`, as far as this module reads it. */
export type MicPermission = { readonly state: string; onchange: ((event: Event) => void) | null }

export type AudioLifecycleDeps<Mic extends LifecycleMic> = {
  context: LifecycleContext
  /** Opens the microphone. Must call `getUserMedia` before it awaits anything, so a call from a tap counts as that tap. */
  connectMicrophone: () => Promise<Mic>
  /** Routes a newly opened microphone into the analysis. A throw or a rejection means it cannot be routed (the capture failed to set up), so the lifecycle stops asking for it. */
  onMicrophone: (mic: Mic) => void | Promise<void>
  /** The microphone permission, where the Permissions API has it; null where it does not. */
  queryMicPermission: () => Promise<MicPermission | null>
  pauseDrawing: () => void
  resumeDrawing: () => void
  /** The context is running again after a stop: the audio clock stood still meanwhile. */
  onContextResumed: () => void
  setHint: (hint: SoundHint) => void
  /** How each request for the microphone ended. */
  onMicOutcome?: (answer: MicAnswer) => void
  /** A clock in ms. Where given, a request made from a tap that is refused faster than a person can answer a prompt
   * (QUICK_DENIAL_MS) reads as blocked: the browser answered for them (Safari keeps a denial for the page, Chrome's block). */
  now?: () => number
}

type MicState = 'none' | 'connecting' | 'live' | 'ended' | 'failed' | 'unavailable'

type EventTargetLike = {
  addEventListener: (type: string, listener: (event: Event) => void, options?: AddEventListenerOptions) => void
  removeEventListener: (type: string, listener: (event: Event) => void, options?: AddEventListenerOptions) => void
}

/** The events that count as a user gesture for starting audio (touchend on iOS; pointerup, click and keydown elsewhere). */
const GESTURE_EVENTS = ['touchend', 'pointerup', 'click', 'keydown']
/** How long the load-time resume may stay unanswered before the tap hint shows. */
const SETTLE_TIMEOUT_MS = 1000
/** A refusal faster than this came with no prompt shown. */
const QUICK_DENIAL_MS = 250
/** Chromium's message for a prompt closed without an answer. No other browser says, and their permission state can't tell either. */
const DISMISSED_MESSAGE = 'Permission dismissed'
const GESTURE_OPTIONS: AddEventListenerOptions = { capture: true, passive: true }

// A denied permission fails with NotAllowedError (SecurityError in older WebKit). No microphone, or no getUserMedia at all (a page not
// served over HTTPS), cannot be fixed by tapping again; anything else (the microphone busy in a call) can.
const DENIED_ERRORS = new Set(['NotAllowedError', 'SecurityError'])
const UNAVAILABLE_ERRORS = new Set(['NotFoundError', 'OverconstrainedError', 'TypeError'])

const errorName = (error: unknown): string => (typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '')
const errorMessage = (error: unknown): string => (typeof error === 'object' && error !== null && 'message' in error ? String(error.message) : '')

export class AudioLifecycle<Mic extends LifecycleMic> {
  private mic: MicState = 'none'
  private track: MicTrack | null = null
  private blocked = false
  private started = false
  /** The load-time attempt is over (the microphone answered and the context's resume settled): until then no hint shows. */
  private settled = false
  private visible = true
  private wasRunning: boolean
  private hint: SoundHint | undefined = undefined
  /** A retry's request is in flight: its answer is published even when the hint is unchanged (the sound hint shows the result). */
  private answerPending = false

  constructor(private readonly deps: AudioLifecycleDeps<Mic>) {
    this.wasRunning = deps.context.state === 'running'
    deps.context.addEventListener('statechange', this.contextChanged)
    void deps.queryMicPermission().then(this.watchPermission, () => undefined)
    this.publish()
  }

  /** Asks for the microphone and resumes the context at load. The tap hint shows only if this does not get running sound. Returns true when
   * it asked. */
  start = (): boolean => {
    if (this.started) return false
    this.started = true
    this.resumeContext()
    this.connect()
    return true
  }

  /** The first request, from a click that asks for the sound: starts the lifecycle, resuming the context and opening the microphone in this
   * same call stack. Once started it is a `retry`, one that also asks again when none was found (it may be
   * plugged in by now). Returns true when it asked for the microphone. */
  request = (): boolean => {
    if (this.started) {
      if (this.mic === 'unavailable') this.mic = 'none'
      return this.retry()
    }
    this.started = true
    // Connecting first, so the context's state change does not show a hint for a microphone already denied.
    this.connect(true)
    this.resumeContext()
    return true
  }

  /** The visitor went on without sound before the microphone was asked for. Nothing is asked, but the lifecycle starts, so the sound
   * hint (then its mute icon) shows and a press on it asks. */
  standBy = (): void => {
    if (this.started) return
    this.started = true
    this.settled = true
    this.publish()
  }

  /** Whether the lifecycle has started: asked at load or from a click, or standing by. */
  isStarted = (): boolean => this.started

  /** A tap, a click or a key. Resumes the context and opens the microphone in this same call stack, with nothing awaited before either. */
  gesture = (): void => {
    if (!this.started) return
    this.settled = true
    this.resumeContext()
    // A tap anywhere never prompts: it only reopens a microphone the system closed (a lock or a call ended its track). Asking for one
    // that was never granted is the sound hint's and the mute icon's job (retry).
    if (this.mic === 'live' && this.track?.readyState === 'ended') this.mic = 'ended'
    if (this.mic === 'ended') this.connect(true)
    this.publish()
  }

  /** A press on the sound hint or its mute icon: resumes the context and asks for the microphone, inside that press's handler. A
   * hard-denied microphone is asked for too, since it opens once the site's setting allows it. Returns true when it asked for the
   * microphone: the hint is then set again once the request is answered, even if unchanged. */
  retry = (): boolean => {
    if (!this.started) return false
    this.settled = true
    this.resumeContext()
    const asks = this.wantsMicrophone()
    if (asks) {
      this.answerPending = true
      this.connect(true)
    }
    this.publish()
    return asks
  }

  /** The page was hidden (locked, another tab, another app) or shown again. */
  setVisible = (visible: boolean): void => {
    if (visible === this.visible) return
    if (visible) this.shown()
    else {
      this.visible = false
      this.deps.pauseDrawing()
    }
  }

  /** The page came back from the back-forward cache (`pageshow` with `persisted`): shown again whatever the visibility said. */
  restored = (): void => {
    this.shown()
  }

  /** Wires the lifecycle to the page's events. Returns the function that unwires it. */
  attach = (doc: EventTargetLike & { readonly visibilityState: string }, win: EventTargetLike): (() => void) => {
    const onVisibility = (): void => this.setVisible(doc.visibilityState === 'visible')
    const onPageShow = (event: Event): void => {
      if ((event as PageTransitionEvent).persisted) this.restored()
    }
    const onPageHide = (): void => this.setVisible(false)
    const onGesture = (): void => this.gesture()
    this.visible = doc.visibilityState === 'visible'
    GESTURE_EVENTS.forEach((type) => win.addEventListener(type, onGesture, GESTURE_OPTIONS))
    doc.addEventListener('visibilitychange', onVisibility)
    win.addEventListener('pageshow', onPageShow)
    win.addEventListener('pagehide', onPageHide)
    // Already hidden (loaded in a background tab): pause now, so the return restarts the frame clocks.
    if (!this.visible) this.deps.pauseDrawing()
    return () => {
      GESTURE_EVENTS.forEach((type) => win.removeEventListener(type, onGesture, GESTURE_OPTIONS))
      doc.removeEventListener('visibilitychange', onVisibility)
      win.removeEventListener('pageshow', onPageShow)
      win.removeEventListener('pagehide', onPageHide)
    }
  }

  private shown = (): void => {
    this.visible = true
    if (this.started) {
      this.resumeContext()
      // Never asked (standing by): coming back to the page doesn't prompt either.
      if (this.mic !== 'none' && this.wantsMicrophone()) this.connect()
    }
    this.deps.resumeDrawing()
    this.publish()
  }

  private wantsMicrophone = (): boolean => {
    if (this.mic === 'live' && this.track?.readyState === 'ended') this.mic = 'ended'
    return this.mic === 'none' || this.mic === 'ended' || this.mic === 'failed'
  }

  private resumeContext = (): void => {
    if (this.deps.context.state === 'running') return
    // Rejected on iOS until an interruption is over, or without a gesture: the next tap tries again.
    this.deps.context.resume().catch(() => undefined)
  }

  private contextChanged = (): void => {
    const running = this.deps.context.state === 'running'
    if (running && !this.wasRunning) this.deps.onContextResumed()
    this.wasRunning = running
    this.publish()
  }

  // The load-time request answered. A granted microphone can let the context run without a tap (iOS allows audio while capturing), so
  // resume once more and settle when that resume does, or after a second if it never answers (held for a gesture).
  private settle = (resumeFirst: boolean): void => {
    if (this.settled) return
    const done = (): void => {
      if (this.settled) return
      this.settled = true
      this.publish()
    }
    if (!resumeFirst || this.deps.context.state === 'running') return done()
    this.deps.context.resume().then(done, done)
    setTimeout(done, SETTLE_TIMEOUT_MS)
  }

  private connect = (fromGesture = false): void => {
    this.mic = 'connecting'
    const askedAt = fromGesture ? this.deps.now?.() ?? null : null
    // An ended event from the previous track must not reset the state while this request is pending.
    this.track = null
    this.deps.connectMicrophone().then((mic) => {
      // Live only once the microphone reaches the analysis: a failed routing leaves it unavailable, not falsely live.
      Promise.resolve().then(() => this.deps.onMicrophone(mic)).then(() => {
        this.mic = 'live'
        this.blocked = false
        const track = mic.mediaStream.getAudioTracks()[0] ?? null
        this.track = track
        track?.addEventListener('ended', () => {
          if (this.track !== track) return
          this.mic = 'ended'
          this.publish()
        })
        this.publish()
        this.settle(true)
        this.deps.onMicOutcome?.('granted')
      }).catch((error: unknown) => {
        console.error('Microphone routing failed:', error)
        this.mic = 'unavailable'
        this.settle(false)
        this.publish()
        this.deps.onMicOutcome?.('unavailable')
      })
    }, (error: unknown) => {
      const name = errorName(error)
      this.mic = UNAVAILABLE_ERRORS.has(name) ? 'unavailable' : 'failed'
      if (!DENIED_ERRORS.has(name)) {
        this.settle(false)
        console.error('Microphone failed:', error)
        this.publish()
        this.deps.onMicOutcome?.('unavailable')
        return
      }
      // Denied: blocked in the settings when the Permissions API says so, or cannot tell, or when a tap's request was refused with no
      // prompt shown. A dismissed prompt reads `prompt` and the next tap asks again.
      const quick = askedAt !== null && this.deps.now !== undefined && this.deps.now() - askedAt < QUICK_DENIAL_MS
      void this.deps.queryMicPermission().then((permission) => {
        this.blocked = quick || permission === null || permission.state === 'denied'
        this.settle(false)
        this.publish()
        // Safari's and Firefox's refusal for the page, and a block by the operating system, can read `prompt` or `granted`.
        this.deps.onMicOutcome?.(!this.blocked && errorMessage(error) === DISMISSED_MESSAGE ? 'dismissed' : 'denied')
      }, () => {
        this.blocked = true
        this.settle(false)
        this.publish()
        this.deps.onMicOutcome?.('denied')
      })
    })
    this.publish()
  }

  private watchPermission = (permission: MicPermission | null): void => {
    if (!permission) return
    this.blocked = permission.state === 'denied'
    permission.onchange = (): void => {
      this.blocked = permission.state === 'denied'
      // Allowed in the settings: open it now, with no reload and no tap (an open microphone needs none once it is allowed).
      if (permission.state === 'granted' && this.started && this.wantsMicrophone()) this.connect()
      this.publish()
    }
    this.publish()
  }

  private currentHint = (): SoundHint => {
    // Nothing has been asked for yet, so there is nothing to fix, even where the microphone is already denied.
    if (!this.started) return null
    if (this.mic === 'unavailable') return null
    // A request in flight keeps what is shown (none at load; the hint or its icon after a press on it), so a retry does not flash it away and back.
    if (this.mic === 'connecting') return this.hint ?? null
    if (this.blocked && this.mic !== 'live') return 'blocked'
    if (!this.settled) return null
    if (this.deps.context.state !== 'running' || this.mic !== 'live') return 'tap'
    return null
  }

  private publish = (): void => {
    const hint = this.currentHint()
    const answered = this.answerPending && this.mic !== 'connecting'
    if (answered) this.answerPending = false
    if (hint === this.hint && !answered) return
    this.hint = hint
    this.deps.setHint(hint)
  }
}
