import { loopEntry, PlaybackLog, songTimeAt, type PlaybackLoop } from './playbackLog'

// The lab's player: an audio file decoded into the lab's own audio context and played through an AudioBufferSourceNode, so every start
// lands on the context's sample clock, the same clock the capture worklet counts frames on. Each play, seek, loop change and pause is
// logged on the analysis clock (PlaybackLog), from which a recording maps onto the song exactly. A change restarts the source node a
// moment ahead (START_AHEAD_S), so the log can say exactly when it took effect.

export type PlayerMode = 'mic' | 'direct'

export type PlayerFile = { name: string; durationMs: number; size: number }

export type PlayerState = {
  file: PlayerFile | null
  playing: boolean
  /** The song position now, ms. */
  positionMs: number
  loop: PlaybackLoop | null
  mode: PlayerMode
  loading: boolean
  error: string | null
}

/** Where the player's sound goes: the speakers, and the analysis's input for the direct mode. */
export type PlayerRoutes = {
  speakers: AudioNode
  analysis: AudioNode
  /** Called with the mode, so the microphone feeds the analysis in mic mode and not in direct mode (or the room would count twice). */
  onMode: (mode: PlayerMode) => void
}

const START_AHEAD_S = 0.03
// While scrubbing, how long each piece plays before jumping to where the drag has got to: long enough to hear what is there.
const SCRUB_PIECE_MS = 140

export class LocalPlayer {
  readonly log = new PlaybackLog()
  private buffer: AudioBuffer | null = null
  private file: PlayerFile | null = null
  private source: AudioBufferSourceNode | null = null
  private readonly output: GainNode
  private mode: PlayerMode = 'mic'
  private loop: PlaybackLoop | null = null
  private loading = false
  /** Counts loads, so one that finishes after a newer one began is dropped. */
  private loads = 0
  private error: string | null = null
  /** Where the song was when playback last stopped, for a resume and for the position while paused. */
  private pausedAtMs = 0
  /** A drag through the song: where it has got to since the piece playing began (null once played), and whether to play on after it. */
  private scrubbing: { toMs: number | null; playOn: boolean; timer: number } | null = null

  /**
   * `analysisMs` turns the context's time (seconds) into the analysis clock (ms), so the log is on the frames' clock. It is the caller's,
   * because only the caller sees the frames arrive.
   */
  constructor(private readonly context: AudioContext, private readonly routes: PlayerRoutes, private readonly analysisMs: (contextSeconds: number) => number) {
    this.output = context.createGain()
    this.applyMode()
  }

  state = (): PlayerState => ({
    file: this.file,
    playing: this.source !== null,
    positionMs: this.positionMs(),
    loop: this.loop,
    mode: this.mode,
    loading: this.loading,
    error: this.error,
  })

  isPlaying = (): boolean => this.source !== null

  positionMs = (): number => {
    if (this.scrubbing?.toMs != null) return this.scrubbing.toMs
    if (!this.source) return this.pausedAtMs
    return songTimeAt(this.log.segments(), this.analysisMs(this.context.currentTime)) ?? this.pausedAtMs
  }

  /** Decodes a file (stopping what plays). Resolves when it is ready; a failure shows in `state().error`. */
  load = async (file: File): Promise<void> => {
    this.endScrub()
    this.pause()
    const load = ++this.loads
    this.loading = true
    this.error = null
    try {
      const buffer = await this.context.decodeAudioData(await file.arrayBuffer())
      // Another file was picked meanwhile.
      if (load !== this.loads) return
      this.buffer = buffer
      this.file = { name: file.name, durationMs: buffer.duration * 1000, size: file.size }
      this.loop = null
      this.pausedAtMs = 0
    } catch (err) {
      if (load !== this.loads) return
      this.error = `${file.name} could not be decoded: ${err instanceof Error ? err.message : String(err)}`
    } finally {
      if (load === this.loads) this.loading = false
    }
  }

  /** Plays from `fromMs`, or from where it is. Returns the analysis time the sound starts at, or null with no file. */
  play = (fromMs: number = this.positionMs()): number | null => this.start(fromMs)

  /** Plays or pauses, from a click or key (which lets a context the browser started suspended run). */
  toggle = (): void => {
    if (this.source) this.pause()
    else this.context.resume().then(() => this.play()).catch(() => undefined)
  }

  /** Follows a drag through the song, playing pieces from where it is. End it with endScrub. */
  scrub = (toMs: number): void => {
    const clamped = Math.max(0, Math.min(toMs, this.file?.durationMs ?? 0))
    if (this.scrubbing) {
      this.scrubbing.toMs = clamped
      return
    }
    if (this.context.state === 'suspended') this.context.resume().catch(() => undefined)
    this.scrubbing = { toMs: null, playOn: this.source !== null, timer: window.setInterval(this.playPiece, SCRUB_PIECE_MS) }
    this.start(clamped)
  }

  /** The drag is over: plays on from there if it was playing before, else stops there. */
  endScrub = (): void => {
    if (!this.scrubbing) return
    const { timer, playOn, toMs } = this.scrubbing
    window.clearInterval(timer)
    const position = toMs ?? this.positionMs()
    this.scrubbing = null
    if (!playOn) {
      this.pause()
      this.seek(position)
    } else if (toMs !== null) {
      // Started, not sought: the piece playing may have reached the song's end and stopped.
      this.start(position)
    }
  }

  private playPiece = (): void => {
    if (this.scrubbing?.toMs == null) return
    const { toMs } = this.scrubbing
    this.scrubbing.toMs = null
    this.start(toMs)
  }

  pause = (): void => {
    if (!this.source) return
    this.pausedAtMs = this.positionMs()
    this.stopSource()
    this.log.record({ atMs: this.analysisMs(this.context.currentTime), songMs: null, loop: null })
  }

  seek = (toMs: number): void => {
    const clamped = Math.max(0, Math.min(toMs, this.file?.durationMs ?? 0))
    if (this.source) this.start(clamped)
    else this.pausedAtMs = clamped
  }

  /** Loops between two song positions (null stops looping), from now on. Outside the loop, playback jumps to its start. */
  setLoop = (loop: PlaybackLoop | null): void => {
    this.loop = loop && loop.endMs > loop.startMs ? loop : null
    if (!this.source) return
    const position = this.positionMs()
    this.start(this.loop && (position >= this.loop.endMs || position < this.loop.startMs) ? this.loop.startMs : position)
  }

  setMode = (mode: PlayerMode): void => {
    this.mode = mode
    this.applyMode()
  }

  private applyMode = (): void => {
    this.output.disconnect()
    this.output.connect(this.routes.speakers)
    if (this.mode === 'direct') this.output.connect(this.routes.analysis)
    this.routes.onMode(this.mode)
  }

  private start = (fromMs: number): number | null => {
    const { buffer, file } = this
    if (!buffer || !file) return null
    // A restart (a seek, a loop change) stops the old sound now and the new one starts a moment ahead: that gap is logged as a pause, not
    // as the old position playing on.
    if (this.source) {
      this.stopSource()
      this.log.record({ atMs: this.analysisMs(this.context.currentTime), songMs: null, loop: null })
    }
    // At or past the loop's end (B set while paused past it, a seek past it), playback starts at the loop's start, as setLoop does.
    const from = loopEntry(Math.max(0, Math.min(fromMs, file.durationMs)), this.loop)
    const source = this.context.createBufferSource()
    source.buffer = buffer
    if (this.loop) {
      source.loop = true
      source.loopStart = this.loop.startMs / 1000
      source.loopEnd = this.loop.endMs / 1000
    }
    source.connect(this.output)
    const when = this.context.currentTime + START_AHEAD_S
    source.start(when, from / 1000)
    const atMs = this.analysisMs(when)
    this.log.record({ atMs, songMs: from, loop: this.loop })
    // Until the new sound starts the log reads as paused, so the position reads as where it is about to play from.
    this.pausedAtMs = from
    // The end of the file (not looping): logged as a pause at the moment it ends, and the position back to the start.
    source.onended = (): void => {
      if (this.source !== source) return
      this.source = null
      this.pausedAtMs = 0
      this.log.record({ atMs: atMs + (file.durationMs - from), songMs: null, loop: null })
    }
    this.source = source
    return atMs
  }

  private stopSource = (): void => {
    const { source } = this
    this.source = null
    if (!source) return
    source.onended = null
    source.stop()
    source.disconnect()
  }
}
