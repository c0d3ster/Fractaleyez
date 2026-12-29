import { AnalysisHost, AudioSource, DEFAULT_ENABLED_BANDS, DEFAULT_FEED_SETTINGS, RhythmLabeler, RollReader } from 'beatsense'
import type { DrumKind, FeedSettings, FrameReading, RhythmInput } from 'beatsense'
import { animationFrameTicker, type AnalysisSource, type Ticker } from 'beatsense-ui'
// The worklet entry, bundled on its own and served as its own module (see vite.config.ts); this is its URL.
import workletUrl from 'beatsense/worklet?worker&url'

import { AudioClock } from './audioClock'
import { loadDrumThresholds, saveDrumThresholds } from './drumThresholdStore'
import { FrameRate } from './frameRate'
import { PageFrames } from './pageFrames'
import { RollingStats, type PerfReading } from './perfStats'
import { isRiserOpen, labelKindFor, type Label, type LabelAction, type LabelKind } from './recording/labels'
import { tallySession, type SessionTally } from './recording/liveView'
import { RecentHistory } from './recording/recentHistory'
import { LocalPlayer, type PlayerMode } from './player/localPlayer'
import type { DrumDetection, LabSessionFile, SessionPlayback } from './recording/sessionFile'
import { SessionRecorder, type RecorderPhase } from './recording/sessionRecorder'
import { ThresholdLog } from './recording/thresholdLog'

export type LabPhase = 'idle' | 'starting' | 'running' | 'failed'

/** The microphone: not open, waiting on the browser's permission prompt, open, or closed after it was open (unplugged, or access revoked). */
export type MicState = 'off' | 'asking' | 'on' | 'ended'

export type LabStatus = {
  phase: LabPhase
  mic: MicState
  /** The audio context's sample rate, Hz, while it is open. */
  sampleRate: number | null
  /** Frames that arrived from the capture worklet in the last second (60 while audio flows into it). */
  framesPerSecond: number
  /** Why the last start failed. */
  error: string | null
  /** What the page, the HUDs' drawing and the analysis cost over the last second. */
  perf: PerfReading
}

export type RecordingStatus = {
  phase: RecorderPhase
  /** Audio clock, ms, when Record was pressed. */
  startMs: number
  /** Recorded length so far, ms. */
  durationMs: number
  frames: number
  labelCounts: Record<LabelKind, number>
  /** Whether a riser is open (the riser button and R end it next). */
  riserOpen: boolean
  /** The newest label added, for the bar's feedback. */
  lastLabel: Label | null
  /** The stopped session, ready to export. */
  file: LabSessionFile | null
}

/** What the strips under the Beat and Section HUDs draw. */
export type StripSnapshot = {
  /** The strips' right edge, audio clock ms. */
  nowMs: number
  /** The recording's start and your labels while a session records; null for the model alone (no session, or after Stop). */
  session: { startMs: number; labels: readonly Label[] } | null
  /** The model's drum hits and readings over the last couple of minutes (the whole window of either strip). */
  drumHits: readonly DrumDetection[]
  frames: readonly FrameReading[]
}

/** What a start was doing when it failed, for the message. */
type Stage = 'audio' | 'worklet' | 'microphone'

const errorText = (stage: Stage, err: unknown): string => {
  const detail = err instanceof Error ? err.message : String(err)
  if (stage === 'audio') return `The audio context could not start: ${detail}`
  if (stage === 'worklet') return `The capture worklet failed to load: ${detail}`
  if (err instanceof DOMException && err.name === 'NotAllowedError') return 'Microphone access was denied. Allow it for this page and press Retry.'
  if (err instanceof DOMException && err.name === 'NotFoundError') return 'No microphone was found.'
  if (err instanceof DOMException && err.name === 'NotReadableError') return 'The microphone could not be opened. Another app may be using it.'
  return `The microphone could not be opened: ${detail}`
}

/**
 * What the HUDs read, built from the running analysis the way the Fractaleyez app's main.ts hangs its getters on `window`. Every time is on
 * the audio clock: the analysers stamp theirs from the frames, and `now`, the rhythm name's hold and the snare roll read that clock too.
 */
const createSource = (host: AnalysisHost, clock: AudioClock, snareRoll: RollReader, settings: () => FeedSettings): AnalysisSource => {
  const { beatMonitor, tempoTracker, beatGrid, sectionTracker, drumHits, riserDetector, sweepDetector, keyReader } = host.analysers
  const rhythmLabeler = new RhythmLabeler()
  const rhythmInput = (): RhythmInput => {
    const bpm = tempoTracker.getBpm()
    return { bandOnsets: beatMonitor.getBandOnsets(), periodMs: bpm === null ? null : 60000 / bpm }
  }
  return {
    now: clock.now,
    getBeatTimeline: beatMonitor.getTimeline,
    getBeatTimes: beatMonitor.getBeatTimes,
    getTempo: tempoTracker.getReading,
    getKey: keyReader.getKey,
    getBeatGrid: beatGrid.getState,
    getRhythmLabel: () => rhythmLabeler.read(rhythmInput(), clock.now()),
    getSnareRoll: snareRoll.current,
    getDrumHits: drumHits.getLastHits,
    getRiser: riserDetector.getScore,
    getSweep: sweepDetector.getScore,
    getSongSection: sectionTracker.getState,
    getSectionHistory: sectionTracker.getHistory,
    // The app takes these from its Audio config and the Frequency HUD's toggles; the lab uses the package defaults and the toggles.
    getEnabledBands: () => settings().enabledBands,
    getIgnoreMs: () => settings().ignoreMs,
  }
}

/**
 * The lab's live analysis: the audio context, the capture worklet, the microphone and the analysers, started by a click (a browser only
 * lets an audio context run after a user gesture). The analysis runs here on the page's thread through beatsense's AnalysisHost, so the
 * HUDs can read the analysers directly.
 */
export class LabSession {
  private phase: LabPhase = 'idle'
  private mic: MicState = 'off'
  private error: string | null = null
  private settings: FeedSettings = { ...DEFAULT_FEED_SETTINGS, enabledBands: [...DEFAULT_ENABLED_BANDS] }
  private context: AudioContext | null = null
  private capture: AudioSource | null = null
  private stream: MediaStream | null = null
  private host: AnalysisHost | null = null
  private source: AnalysisSource | null = null
  private clock: AudioClock | null = null
  private readonly recorder = new SessionRecorder()
  /** The drum model's thresholds from the sliders (saved in this browser), and every change of them on the audio clock for the sessions. */
  private drumThresholds: Record<DrumKind, number> = loadDrumThresholds()
  private readonly thresholdLog = new ThresholdLog()
  /** The model's output over the last couple of minutes, kept with or without a recording, for the strips. */
  private readonly history = new RecentHistory()
  /** The lab's file player, once the analysis runs (it plays into the same audio context). */
  private player: LocalPlayer | null = null
  /** Swaps in new analysers (recordTrackFresh), once the analysis runs. */
  private reopenAnalysis: (() => void) | null = null
  /**
   * The audio context's time minus the analysis clock, ms: the lowest seen as frames arrive (the delivery delay can only add to it), so the
   * player can log its changes on the frames' clock. A constant error left in it is what a pass's correction absorbs.
   */
  private contextLagMs = Number.POSITIVE_INFINITY
  private lastLabel: Label | null = null
  private file: LabSessionFile | null = null
  /** Whether the stopped session has been exported (so a new Record can drop it without asking). */
  private exported = false
  private readonly frameRate = new FrameRate()
  private readonly pageFrames = new PageFrames()
  private readonly drawTimes = new RollingStats()
  private readonly analysisTimes = new RollingStats()

  /** The HUDs' ticker (the package default, 30 a second), timing each redraw for the status line. */
  readonly ticker: Ticker = (listener, element) => animationFrameTicker((now) => {
    const started = performance.now()
    listener(now)
    this.drawTimes.add(performance.now() - started, started)
  }, element)

  /** Starts counting the page's frames for the status line (stopped by the returned function). */
  watchFrames = (): (() => void) => {
    this.pageFrames.start()
    return this.pageFrames.stop
  }

  /**
   * Opens the audio and starts the analysis; without the microphone, only what the player feeds it directly is heard. Never rejects: a failure shows in `status().error`, and calling it
   * again retries.
   */
  start = async ({ microphone: useMicrophone = true }: { microphone?: boolean } = {}): Promise<void> => {
    if (this.phase === 'starting' || this.phase === 'running') return
    this.phase = 'starting'
    this.error = null
    let stage: Stage = 'audio'
    try {
      const context = new AudioContext()
      this.context = context
      // Made inside a click, so the browser lets it run; resumed in case it started suspended anyway.
      await context.resume()
      const capture = new AudioSource({ context, workletUrl })
      this.capture = capture
      stage = 'worklet'
      await capture.start()
      if (!useMicrophone) {
        // Silence that never stops, so the worklet keeps measuring frames while nothing plays.
        const silence = context.createConstantSource()
        silence.offset.value = 0
        silence.start()
        this.run(context, capture, silence)
        this.phase = 'running'
        return
      }
      stage = 'microphone'
      this.mic = 'asking'
      const microphone = await capture.connectMicrophone()
      this.stream = microphone.mediaStream
      this.mic = 'on'
      microphone.mediaStream.getAudioTracks().forEach((track) => track.addEventListener('ended', this.handleMicEnded))
      this.run(context, capture, microphone)
      this.phase = 'running'
    } catch (err) {
      this.fail(errorText(stage, err))
    }
  }

  status = (): LabStatus => ({
    phase: this.phase,
    mic: this.mic,
    sampleRate: this.context?.sampleRate ?? null,
    framesPerSecond: this.frameRate.perSecond(performance.now()),
    error: this.error,
    perf: this.perf(performance.now()),
  })

  private perf = (now: number): PerfReading => {
    const page = this.pageFrames.read(now)
    const analysis = this.analysisTimes.read(now)
    return {
      pageFps: page.fps,
      worstFrameMs: page.worstMs,
      drawMs: this.drawTimes.read(now).mean,
      analysisMs: analysis.mean,
      // Analysis time over the last second, as a share of that second.
      analysisShare: analysis.total / 1000,
    }
  }

  /** What the HUDs read, once started. */
  getSource = (): AnalysisSource | null => this.source

  getEnabledBands = (): readonly boolean[] => this.settings.enabledBands

  /** Which onset bands can set off a beat (the Frequency HUD's toggles), applied from the next frame. */
  setEnabledBands = (enabledBands: readonly boolean[]): void => {
    this.settings = { ...this.settings, enabledBands: [...enabledBands] }
    this.host?.setSettings(this.settings)
  }

  getDrumThresholds = (): Readonly<Record<DrumKind, number>> => this.drumThresholds

  /** How sure the drum model has to be for each drum (the Frequency HUD's sliders), from the next hit it calls; kept for the next visit. */
  setDrumThresholds = (thresholds: Readonly<Record<DrumKind, number>>): void => {
    this.drumThresholds = { ...thresholds }
    saveDrumThresholds(this.drumThresholds)
    if (!this.host || !this.clock) return
    this.host.analysers.drumHits.setThresholds(this.drumThresholds)
    this.thresholdLog.push(this.clock.now(), this.host.analysers.drumHits.getThresholds())
  }

  /**
   * Starts a recording (dropping the last one) at the audio clock's now, with the section tracker reset so the session's section log
   * replays to the sections recorded (the Section HUD starts over with it). A no-op until the analysis runs.
   */
  startRecording = (): void => {
    if (!this.clock || !this.host || this.recorder.isRecording()) return
    this.recorder.start(this.clock.now())
    this.lastLabel = null
    this.file = null
    this.exported = false
  }

  /** Stops the recording and makes its file, with the section tracker's ticks from the session. */
  stopRecording = (): LabSessionFile | null => {
    if (!this.clock || !this.host || !this.recorder.isRecording()) return null
    this.recorder.stop(this.clock.now())
    this.file = this.recorder.toFile({
      sectionTicks: this.host.analysers.sectionTracker.getRecording(),
      sampleRate: this.context?.sampleRate ?? null,
      playback: this.recordedPlayback(),
      drumThresholds: this.thresholdLog.between(this.recorder.getStartMs(), this.recorder.getEndMs()),
    })
    this.exported = false
    return this.file
  }

  /** Notes that the stopped session was exported. */
  markExported = (): void => {
    this.exported = true
  }

  /** Whether a new Record would drop a stopped session that was never exported. */
  hasUnexportedSession = (): boolean => this.file !== null && !this.exported

  /** Starts the player and a recording together, so the pass covers the song from where it plays. A no-op with no file loaded. */
  playAndRecord = (): void => {
    if (!this.player?.state().file || this.recorder.isRecording()) return
    this.startRecording()
    this.player.play()
  }

  /**
   * Records the loaded track from its start through analysers that have heard nothing before it, so what they call in one song never
   * hangs on the song before (the ear check). Record and playAndRecord keep the running ones. Waits for the section model first (rejects
   * if it can't load), or the song would start on a tracker without one.
   */
  recordTrackFresh = async (): Promise<void> => {
    if (!this.player?.state().file || this.recorder.isRecording()) return
    this.reopenAnalysis?.()
    await this.host?.analysers.sectionModelReady
    this.startRecording()
    this.player.play(0)
  }

  /** The labels so far (live, not a copy). */
  getLabels = (): readonly Label[] => this.recorder.getLabels()

  getPlayer = (): LocalPlayer | null => this.player

  /**
   * What the player did during the stopped recording, if it played a file in it. The file and the mode are read at Stop: the player bar
   * keeps both from changing while a recording runs, so they held for the whole pass.
   */
  private recordedPlayback = (): SessionPlayback | undefined => {
    const file = this.player?.state().file
    if (!this.player || !file) return undefined
    const segments = this.player.log.between(this.recorder.getStartMs(), this.recorder.getEndMs())
    if (!segments.some(({ songMs }) => songMs !== null)) return undefined
    return { file, mode: this.player.state().mode, segments }
  }

  /**
   * Adds a label at the audio clock's now: the newest audio delivered, so the label lands where the person heard the hit, plus their
   * reaction time (moved on the review page). Null when not recording. Read off the audio context, as the playback log is: the HUDs' clock
   * eases onto the audio over many seconds after a slow start, and a label stamped by it could land most of a second early.
   */
  addLabel = (action: LabelAction): Label | null => {
    if (!this.context) return null
    const label = this.recorder.addLabel(labelKindFor(action, this.recorder.getLabels()), this.analysisMs(this.context.currentTime))
    if (label) this.lastLabel = label
    return label
  }

  /** Removes the newest label (a mistaken press) while recording. */
  undoLabel = (): Label | null => {
    const label = this.recorder.undoLabel()
    if (label) this.lastLabel = null
    return label
  }

  recordingStatus = (): RecordingStatus => ({
    phase: this.recorder.getPhase(),
    startMs: this.recorder.getStartMs(),
    durationMs: this.recorder.durationMs(),
    frames: this.recorder.frameCount(),
    labelCounts: this.recorder.labelCounts(),
    riserOpen: isRiserOpen(this.recorder.getLabels()),
    lastLabel: this.lastLabel,
    file: this.file,
  })

  /**
   * What the strips draw over the last `windowMs`: the model's output always (once the analysis runs), and your labels while recording.
   * Null before the analysis starts. The frames are a new list of the window; the labels and hits are read in place.
   */
  stripSnapshot = (windowMs: number): StripSnapshot | null => {
    if (!this.clock) return null
    const nowMs = this.clock.now()
    return {
      nowMs,
      session: this.recorder.isRecording() ? { startMs: this.recorder.getStartMs(), labels: this.recorder.getLabels() } : null,
      drumHits: this.history.getDrumHits(),
      frames: this.history.framesSince(nowMs - windowMs),
    }
  }

  /** The recording's labels against the drum model's hits, per drum (recording or stopped; null before the first Record). */
  tally = (): SessionTally | null =>
    this.recorder.getPhase() === 'idle' ? null : tallySession(this.recorder.getLabels(), this.recorder.getDrumHits())

  private run = (context: AudioContext, capture: AudioSource, microphone: AudioNode): void => {
    const clock = new AudioClock()
    this.clock = clock
    let analysis = this.openAnalysis(clock)
    this.reopenAnalysis = (): void => {
      analysis = this.openAnalysis(clock)
    }
    // In effect from the first frame (the audio clock starts at the first frame's time, at or after 0).
    this.thresholdLog.push(0, analysis.host.analysers.drumHits.getThresholds())
    // Every frame the worklet measures goes to the analysis, whatever the display is doing; the riser and sweep are always shown here, so
    // the frames always carry the spectrum (the AudioSource and AnalysisHost default).
    capture.onFrame((frame) => {
      const { host, snareRoll } = analysis
      const { drumHits, tempoTracker } = host.analysers
      const started = performance.now()
      const reading = host.push(frame)
      const { t } = reading
      this.analysisTimes.add(performance.now() - started, started)
      clock.observe(t)
      this.contextLagMs = Math.min(this.contextLagMs, context.currentTime * 1000 - t)
      const lastHits = drumHits.getLastHits()
      this.history.push(reading, lastHits)
      if (this.recorder.isRecording()) this.recorder.addFrame(reading, lastHits)
      this.frameRate.count(performance.now())
      // The app ticks the roll on each drawn frame; here on each analysed frame, on the analysis clock. It reads at most 20 times a second.
      snareRoll.tick(drumHits.getRollHits, tempoTracker.getPeriodMs(), t)
    })
    // Through a unity gain, as the app routes the microphone through its volume.
    const gain = context.createGain()
    microphone.connect(gain)
    gain.connect(capture.input)
    // In direct mode the player feeds the analysis itself, so the mic is muted to it (it would add the room's copy of the same sound).
    const muteMicFor = (mode: PlayerMode): void => {
      gain.gain.setValueAtTime(mode === 'direct' ? 0 : 1, context.currentTime)
    }
    this.player = new LocalPlayer(context, { speakers: context.destination, analysis: capture.input, onMode: muteMicFor }, this.analysisMs)
  }

  /** An audio context time (seconds) on the analysis clock (ms). */
  private analysisMs = (seconds: number): number => seconds * 1000 - (Number.isFinite(this.contextLagMs) ? this.contextLagMs : 0)

  /** New analysers that have heard nothing, read by the HUDs from here on. */
  private openAnalysis = (clock: AudioClock): { host: AnalysisHost; snareRoll: RollReader } => {
    const host = new AnalysisHost()
    const snareRoll = new RollReader()
    host.setSettings(this.settings)
    host.analysers.drumHits.setThresholds(this.drumThresholds)
    this.host = host
    this.source = createSource(host, clock, snareRoll, () => this.settings)
    return { host, snareRoll }
  }

  private handleMicEnded = (): void => {
    this.mic = 'ended'
  }

  private fail = (message: string): void => {
    console.error(`beatsense lab: ${message}`)
    this.capture?.stop()
    this.stream?.getTracks().forEach((track) => track.stop())
    this.context?.close().catch(() => undefined)
    this.capture = null
    this.stream = null
    this.context = null
    this.host = null
    this.clock = null
    this.source = null
    this.mic = 'off'
    this.phase = 'failed'
    this.error = message
  }
}
