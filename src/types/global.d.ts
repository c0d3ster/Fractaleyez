import type { AppConfig, LayerId, LayerRegion } from '../config/configDefaults'
import type { ConfigSectionKey } from '../components/config/context/ConfigProvider'
import type { ActiveGesture } from '../input/touchController'
import type { ControlsMode } from '../config/mobileControls.config'
import type { StoredShape } from '../config/storedConfig'
import type { BeatTimeline, DrumKind, GridState, MusicalKey, SectionSlot, SectionState, TempoReading, RhythmLabel, RhythmPattern, RollLevel } from 'beatsense'
import type { LagEstimate } from '../audioanalysis/lag-estimate'
import type { LagMeasurement } from '../audioanalysis/lag-probe'
import type { QualityStatus } from '../visualization/quality-controller'
import type { StutterSummary } from '../visualization/stutter-monitor'
import type { JuliaShape } from '../visualization/julia-visualizer'
import type { PerfProbeControls } from '../visualization/perf'
import type { Follow } from '../visualization/layers/people-follow'

// Window Management API — not yet in TypeScript's lib.dom.d.ts.
// https://developer.mozilla.org/en-US/docs/Web/API/Window_Management_API
interface ScreenDetailed extends Screen {
  readonly availLeft: number
  readonly availTop: number
  readonly left: number
  readonly top: number
  readonly isPrimary: boolean
  readonly isInternal: boolean
  readonly devicePixelRatio: number
  readonly label: string
}

interface ScreenDetails extends EventTarget {
  readonly screens: ScreenDetailed[]
  readonly currentScreen: ScreenDetailed
}

declare global {
  interface Window {
    config: AppConfig
    webkitAudioContext: typeof AudioContext
    setVirtualCameraPosition?: (x: number, y: number) => void
    getVirtualCameraPosition?: () => { x: number; y: number }
    /** Points the orbit camera at a screen position, the same path the mouse steers through (the mobile shell's touch steering). */
    steerCameraTo?: (point: { clientX: number; clientY: number }) => void
    setCameraMouseTracking?: (enabled: boolean) => void
    /** The shape pad's bridge, to the front-most fractal (layers/pipeline.ts); the read is null until the stack has had one. */
    setJuliaShape?: (re: number, im: number) => void
    /** Sets off the post-processing shockwave now, as a beat would (scripts/bench/parity.js uses it, since a scripted page has no beats). */
    triggerShockwave?: () => void
    /** Holds the Glow's bloom at this opacity instead of following the beat (null follows it again); for scripts/bench/parity.js. */
    setGlowLevel?: (level: number | null) => void
    getJuliaShape?: () => JuliaShape | null
    clearJuliaShape?: () => void
    /** The fractal shape picked by hand, as a preset stores it, or null when it is on the slider's path. */
    getManualShape?: () => StoredShape | null
    /** Switches a layer on or off in place; switching on one that is not in the stack brings it in (layerStack.ts). */
    setLayerEnabled?: (id: LayerId, enabled: boolean) => void
    /** Limits a layer to the people on camera or to the background (the `peopleRegions` flag), for scripts/bench. */
    setLayerRegion?: (id: LayerId, region: LayerRegion) => void
    /** Sets a layer's opacity, 0 to 1 (0 leaves it on but not drawn), for scripts/bench. */
    setLayerOpacity?: (id: LayerId, opacity: number) => void
    /** What the Third eye, Tunnel and Lean give this frame, with the head they follow on the screen (PeopleFollow), for scripts/bench. Null before the first frame. */
    getPeopleFollow?: () => Follow | null
    updateConfigItem?: (category: string, item: string, value: string | boolean | number) => void
    /** Restores one item to the active preset's baseline (what double-clicking its slider does). */
    resetConfigItem?: (category: ConfigSectionKey, item: string) => void
    /** The two-finger gesture in progress on the mobile shell and the value it has set, or null (input/touchController.ts). */
    getGesture?: () => ActiveGesture | null
    /** Calls `listener` whenever the gesture or its value changes; returns the unsubscribe. */
    subscribeGesture?: (listener: () => void) => () => void
    /** The active on-screen controls mode (components/mobile/controlsMode.ts), for code outside React. */
    getControlsMode?: () => ControlsMode
    /** Calls `listener` on every request for the menu sheet (components/mobile/menuBus.ts); for scripts/bench/mobile-check.js. */
    subscribeOpenMenu?: (listener: (page?: string) => void) => () => void
    /** The same for the account sheet; for scripts/bench/mobile-check.js. */
    subscribeOpenAccount?: (listener: () => void) => () => void
    toggleLiveVideo?: () => void
    getCameraSteer?: () => { x: number; y: number } | null
    /** The logo's drawn outline as fractions of the canvas (y down), or null while it is not on screen; what a drag on the logo is hit-tested against (input/logoDrag.ts). For scripts/bench. */
    getLogoOutline?: () => { x: number; y: number }[] | null
    getBeatTimeline?: () => BeatTimeline
    getLastBeatTime?: () => number | null
    getBeatTimes?: () => readonly number[]
    getSongSection?: () => SectionState
    /** The steady tempo (TempoTracker), or null when there is no rhythm to read. */
    getTempo?: () => TempoReading | null
    /** The key of the music (KeyReader), or null for the first seconds of music. */
    getMusicalKey?: () => MusicalKey | null
    /** Where the beats, bars and 8-bar phrases fall (BeatGrid), as of the last beat, or null before the grid has locked. */
    getBeatGrid?: () => GridState | null
    /** The rhythm the drums make right now (rhythm-pattern.ts, from each band's own onsets at the tracker's tempo), or null when no name is confident enough. Unheld. */
    getRhythmPattern?: () => RhythmPattern | null
    /** The Beat HUD's line: the held rhythm name ("four on the floor"), blank when no name is confident. */
    getRhythmLabel?: () => RhythmLabel
    /** When each drum last hit (drum-hits.ts, main window performance.now), or null before the first. For the Frequency HUD's lights. */
    getDrumHits?: () => Record<DrumKind, number | null>
    /** How much the music sounds like it is rising right now, 0 to 1 (riser.ts). For the Frequency HUD's riser meter. */
    getRiser?: () => number
    /** How much the music sounds like a sweep is climbing the spectrum right now, 0 to 1 (sweep.ts). */
    getSweep?: () => number
    /** The snare roll's note value (4, 8 or 16), held (RollReader), or null when none is heard. Read every frame whatever Auto is doing. */
    getSnareRoll?: () => RollLevel | null
    getSectionHistory?: () => readonly SectionSlot[]
    /** Downloads everything the section tracker saw this session as a JSON file, to be replayed offline. Run it from the console. */
    exportSectionLog?: () => void
    subscribeBeat?: (listener: () => void) => () => void
    measureBeatLag?: (save?: boolean) => Promise<LagMeasurement | null>
    enabledFreqBands?: boolean[]
    getPerfData?: () => {
      fps: number
      frameMs: number
      lag: { estimate: LagEstimate; measurement: LagMeasurement | null; measuring: boolean }
      quality: QualityStatus
      stutters: { display: StutterSummary; video: StutterSummary }
    }
    getQuality?: () => QualityStatus
    /** The frame-time probe the benchmark scripts read (see `visualization/perf`). */
    perfProbe?: PerfProbeControls
    setQuality?: (setting: string) => void
    getScreenDetails?: () => Promise<ScreenDetails>
  }

  interface Performance {
    /** Chromium only. */
    readonly memory?: { readonly usedJSHeapSize: number }
  }

  interface Screen {
    readonly isExtended?: boolean
  }
}

export {}
