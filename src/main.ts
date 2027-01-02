import { AudioSource, DEFAULT_ENABLED_BANDS, nameRhythm, RhythmLabel, RhythmLabeler, RhythmPattern, RollLevel } from 'beatsense'
import { reportProblem, trackEvent, VisitReport } from './analytics'
import { audioAnalysis, createReadWatch } from './audio'
import { AudioFeed } from './audioanalysis/audio-feed'
import { AudioLifecycle, MicPermission } from './audioanalysis/audio-lifecycle'
import { micRequest } from './audioanalysis/mic-request'
import { soundHint } from './audioanalysis/sound-hint'
import { VisualTap } from './audioanalysis/visual-tap'
import { exportSectionLog } from './audioanalysis/section-export'
import { DEFAULT_DETECTOR_MS, detectorCalibration, estimateLag, LagEstimate, median } from './audioanalysis/lag-estimate'
import { LagProbe } from './audioanalysis/lag-probe'
import { nextEffectState } from './config/effectToggle'
import { readHotkey } from './config/hotkeys'
import { isLayerOn, isTypeOn } from './config/layerStack'
import { bootConfig, bootOnLook, bootOnPreset } from './config/bootConfig'
import { BootPreset, hasPresetLink, loadBootPreset } from './config/bootPreset'
import { bootLoader } from './loader'
import { logoFollows, peopleSourceKind, usesPeopleMask } from './visualization/layers/plan'
import { type ReadPreset, readPreset } from './config/loadedPreset'
import { applyPresetStart } from './config/presetStart'
import { configDefaults, LayerType } from './config/configDefaults'
import { createLayerPipeline, LayerPipeline, prefetchClip, prefetchLogo, releasePrefetchedLogo } from './visualization/layers'
import { canFindPeople, canShowPeople, peopleRegions } from './visualization/person-mask'
import { FRAME_GAP_MS, motionStepMs, shouldDrawForVideoFrame, shouldDrawUnderCap } from './visualization/frame-cap'
import { loadTracker } from './visualization/load-tracker'
import { logStartupReport, perfProbe, STARTUP_WATCH_MS, startupTimeline } from './visualization/perf'
import { qualityController } from './visualization/quality-controller'
import { displayStutters, videoStutters } from './visualization/stutter-monitor'
import { videoFrameSignal } from './visualization/video-frame-signal'
import { previewLock } from './components/presets/previewLock'
import { setGesturesPaused, startTouchController } from './input/touchController'
import { startLongPressMenu } from './input/longPressMenu'
import { getControlsMode } from './components/mobile/controlsMode'
import { isMenuOpen, subscribeMenuOpen, subscribeOpenAccount, subscribeOpenMenu } from './components/mobile/menuBus'
import { getLogoCursor, isLogoDragActive, startLogoDrag } from './input/logoDrag'
import { startWheelZoom } from './input/wheelZoom'
import { tourEvents } from './tour/tourEvents'
import { tourResume } from './tour/tourResume'
import { isFirstVisit, markOnboardingSeen } from './utils/firstVisit'
import { isPhone } from './utils/isPhone'
import { isSigningUp, pendingPreset } from './utils/pendingPreset'
import { resumeLogoStore } from './utils/tourLogoStore'
import { isMobileShell, subscribeMobileShell } from './utils/useMobileShell'

startupTimeline.mark('main')

// A shared preset link boots on that preset (see below); anything else boots on the default look, so its first clip can start
// downloading now rather than when the pipeline is built.
const isPresetLink = hasPresetLink(window.location.search)
const [bootClip] = configDefaults.video.clips
if (!isPresetLink && bootClip !== undefined && configDefaults.layers.meta.video.enabled.value) prefetchClip(bootClip)
const [bootLogo] = configDefaults.logo.sprite.value
if (!isPresetLink && bootLogo !== undefined && configDefaults.layers.meta.logo.enabled.value) prefetchLogo(bootLogo)

// On a first visit the microphone waits for a click (micRequest) instead of being asked for at load.
const waitsForMicRequest = isFirstVisit()

// How long a shared link's preset may hold back the first frame: the preset and pack lists, then the preset unless it is cached. Past
// this the visuals start on the default look and ConfigProvider loads the preset once the UI is up, as it does for one that needs sign-in.
const BOOT_PRESET_WAIT_MS = 2500

// Size of the fft transform performed on audio stream
const FFT_SIZE = 512

// Create the audio components required for analysis
const { beatMonitor, tempoTracker, beatGrid, sectionTracker, drumHits, riserDetector, sweepDetector, snareRoll, keyReader } = audioAnalysis
const audioContext = new (window.AudioContext || window.webkitAudioContext)()
// Measures for the detectors in an AudioWorklet at a fixed 60 frames a second (the bundle is its own webpack entry, see webpack.config.js).
const capture = new AudioSource({ context: audioContext, workletUrl: '/beatsense-worklet.js' })
const visualTap = new VisualTap(audioContext, FFT_SIZE)
// The riser and sweep detectors only feed the Frequency HUD, which polls their scores each frame while it is open.
const riserSweepReads = createReadWatch(1000)
const audioFeed = new AudioFeed(visualTap, audioAnalysis, { readsRiserAndSweep: riserSweepReads.isActive })
const lagProbe = new LagProbe({
  context: audioContext,
  injectClick: visualTap.injectClick,
  subscribeBeat: beatMonitor.subscribe,
  lastBeatTime: beatMonitor.getLastBeatTime,
  now: () => performance.now(),
  frameMs: () => medianFpsFromDeltas(frameDeltaMs).frameMs,
  refreshMs: () => median(displayGapMs),
  workMs: () => median(frameWorkMs),
  predictMs: () => currentLag().totalMs,
  onMeasured: ({ detectorMs }) => detectorCalibration.save(detectorSetup(), detectorMs),
})

// The layer pipeline (created in init) draws the stack (layers.order); which of its layers show is layers.meta[id].enabled.
let pipeline: LayerPipeline | null = null

// Where the camera pad's trailing dot sits (see LayerPipeline.getCameraSteer).
window.getCameraSteer = () => pipeline?.getCameraSteer() ?? null

// A layer hotkey toggles its type's layer, bringing it into the stack when it is not there.
const toggleLayer = (type: LayerType): void => {
  window.setLayerEnabled?.(type, !isLayerOn(window.config.layers, type))
}

document.addEventListener('keydown', (event: KeyboardEvent) => {
  // A premium preview locks the config, hotkeys included.
  if (previewLock.isLocked()) return
  const action = readHotkey(event, document.activeElement?.tagName)
  if (action?.type === 'layer') toggleLayer(action.layer)
  // The same path as the effect's chip.
  else if (action?.type === 'effect') window.updateConfigItem?.('effects', action.effect, nextEffectState(action.effect))
  // Switches the video layer between the live camera and the clips.
  else if (action?.type === 'camera') window.toggleLiveVideo?.()
})

// The quality tier (Auto or fixed) as the perf readout and the pop-out config window see it.
window.getQuality = () => qualityController.getStatus()
// For the benchmark script (scripts/bench), which picks a tier from outside the settings page.
window.setQuality = (setting) => qualityController.setSetting(setting)

// Create timing mechanism. A frame is drawn when the tier's frame cap allows; every display frame still goes to Auto,
// which judges the display's pace, not the drawn one.
let lastFrameTime = 0
let lastDisplayFrameTime = 0
// A longer gap between display frames is a background tab or a stall, not load; Auto ignores it. (The perf readout ignores gaps over 250ms, which is below 4fps.)
const DISPLAY_GAP_MAX_MS = 2000

const FRAME_DELTA_SAMPLES = 60
const frameDeltaMs: number[] = []
// How long each drawn frame takes from the start of its callback until it is handed to the GPU; one term of the Lag figure.
const frameWorkMs: number[] = []
// The gap between display frames (the monitor's refresh, whatever the frame cap); the other term of the Lag figure.
const displayGapMs: number[] = []

// What the beat detector's delay depends on: the sample rate (its windows are a number of samples), which bands can set off a beat, and the Threshold slider. The quality tier no longer does: the detectors run on the worklet's fixed hop.
const detectorSetup = (): string => [
  audioContext.sampleRate,
  (window.enabledFreqBands ?? DEFAULT_ENABLED_BANDS).map((on) => (on ? 1 : 0)).join(''),
  window.config.audio.soundThreshold.value,
].join('|')

const currentLag = (): LagEstimate => estimateLag(
  detectorCalibration.read(detectorSetup(), DEFAULT_DETECTOR_MS),
  medianFpsFromDeltas(frameDeltaMs).frameMs,
  median(frameWorkMs),
  median(displayGapMs),
)
// Shader compiles and first uploads make the first frames slow whatever the scene weighs, so Auto does not judge until this many are drawn.
const STARTUP_FRAMES = 45
let endStartupLoad: (() => void) | null = null
let startupFramesLeft = 0
let loggedStartup = false
// The first frame with everything the look shows: every enabled layer drawn and, when the video layer is on, its clip's first frame.
const noteMeaningfulFrame = (layersReady: boolean): void => {
  if (startupTimeline.at('meaningful') !== null || !layersReady) return
  const videoShown = !isTypeOn(window.config.layers, 'video') || window.config.video.clips.length === 0 || startupTimeline.at('video-ready') !== null
  if (videoShown) startupTimeline.mark('meaningful')
}

// Counts the first frames for the startup timeline, and with the perf probe on logs the timeline once its watch is over.
const noteStartupFrame = (now: number): void => {
  startupTimeline.frame(now)
  if (loggedStartup) return
  loggedStartup = true
  if (perfProbe.isEnabled()) window.setTimeout(() => logStartupReport(startupTimeline.report()), STARTUP_WATCH_MS + 500)
}

const medianFpsFromDeltas = (deltas: number[]): { fps: number; frameMs: number } => {
  if (deltas.length === 0) return { fps: 0, frameMs: 0 }
  const sorted = [...deltas].sort((a, b) => a - b)
  const mid = sorted[Math.floor(sorted.length / 2)]!
  if (mid <= 0) return { fps: 0, frameMs: 0 }
  return { fps: Math.round(1000 / mid), frameMs: Math.round(mid * 10) / 10 }
}

// Initialize variables to track mouse movement and hide mouse after timeout
let idleMouseTimer: ReturnType<typeof setTimeout> | number = 0
let forceMouseHide = false
let idleSoundTimer = 0

// The mobile shell (touch first, at most 820px wide), decided once at load: there AudioLifecycle also pauses the drawing on lock and in
// the background. Both shells run the sound through it (asked for at load, a first-tap fallback, the sound hint).
const mobileShell = isMobileShell()

// How long the visit listens to music and how it runs, for the analytics.
const visitReport = new VisitReport({
  track: trackEvent,
  lookAt: () => startupTimeline.at('meaningful'),
  quality: () => ({ tier: qualityController.getTier(), isAuto: qualityController.getSetting() === 'auto' }),
  // The device, not the layout: a phone held sideways is still one.
  device: isPhone() ? 'phone' : 'desktop',
})

// The draw loop's next frame, so a locked phone or a background tab can stop it (mobile only) and its return start it once.
let frameRequest: number | null = null
let drawingPaused = false

const pauseDrawing = (): void => {
  drawingPaused = true
  if (frameRequest !== null) window.cancelAnimationFrame(frameRequest)
  frameRequest = null
}

const resumeDrawing = (): void => {
  if (!drawingPaused) return
  drawingPaused = false
  // The frame clocks restart now, so the first frame back is not one huge step.
  lastFrameTime = performance.now()
  lastDisplayFrameTime = lastFrameTime
  frameRequest = window.requestAnimationFrame(analyze)
}

// The sound's lifecycle, attached once the visuals have started so a page that loads hidden pauses the draw loop.
let audioLifecycle: AudioLifecycle<MediaStreamAudioSourceNode> | null = null

const queryMicPermission = async (): Promise<MicPermission | null> => {
  try {
    return await navigator.permissions?.query({ name: 'microphone' as PermissionName }) ?? null
  } catch {
    // Firefox has no `microphone` permission name.
    return null
  }
}

// The microphone is asked for at load, or on a first visit from a click through micRequest; if that does not get running sound, the next
// tap or click (or a press on the sound hint) starts it (see AudioLifecycle). Desktop runs the same lifecycle for its hints and retries, but keeps drawing while hidden as it always has.
const initWithMicrophone = (): void => {
  const captureReady = capture.start().then(() => true, (err: unknown) => {
    console.error('Audio capture setup failed:', err)
    return false
  })
  const lifecycle = new AudioLifecycle({
    context: audioContext,
    connectMicrophone: capture.connectMicrophone,
    onMicrophone: (microphone) => captureReady.then((ready) => {
      if (!ready) {
        // No worklet to measure it: close the microphone rather than keep it open unused.
        capture.stopMicrophone()
        throw new Error('Audio capture is not set up')
      }
      visualTap.connect(microphone, capture.input)
    }),
    queryMicPermission,
    pauseDrawing: mobileShell ? pauseDrawing : () => undefined,
    resumeDrawing: mobileShell ? resumeDrawing : () => undefined,
    onContextResumed: audioFeed.resetClock,
    setHint: soundHint.set,
    onMicOutcome: (answer) => tourEvents.emit({ type: 'mic', outcome: micRequest.setAnswer(answer) }),
    now: () => performance.now(),
  })
  soundHint.setRetry(lifecycle.retry)
  micRequest.setRequester(lifecycle)
  // Asked for at load; the tap hint shows only if this does not get running sound.
  if (!waitsForMicRequest) lifecycle.start()
  audioLifecycle = lifecycle
  void captureReady.then(() => connectAudio(null))
}

const connectAudio = (microphone: MediaStreamAudioSourceNode | null): void => {
  // Without a microphone (denied, or the capture worklet failed to load) the visuals still run, on silence.
  if (microphone) visualTap.connect(microphone, capture.input)
  // Every frame the worklet measures goes to the detectors, whatever the display is doing (a slow tier, a hidden tab): they run off its sample clock, not the drawn frames.
  capture.onFrame((frame) => {
    audioFeed.push(frame)
    capture.setSpectrum(audioFeed.wantsSpectrum())
  })
  startupTimeline.mark('audio-ready')
}

// The visuals start as soon as this code has run, before the UI mounts (index.tsx waits for the first frame) and before the microphone
// is asked for, so the logo is on screen while the rest loads. They start on the default look, the same config ConfigProvider boots with.
const startVisuals = (): void => {
  window.config = bootConfig()
  hideCursorOnInactivity()
  lastFrameTime = performance.now()
  lastDisplayFrameTime = lastFrameTime

  startupFramesLeft = STARTUP_FRAMES
  endStartupLoad = loadTracker.begin('startup')
  pipeline = startupTimeline.span('pipeline', () => createLayerPipeline(qualityController))
  releasePrefetchedLogo()
  pipeline.canvas.addEventListener('webglcontextlost', () => reportProblem('graphics lost'))
  // Frames around a resize or a tab coming back say nothing about load; Auto waits them out.
  window.addEventListener('resize', qualityController.disturb)
  document.addEventListener('visibilitychange', qualityController.disturb)
  startTouchGesturesOnShell(pipeline.canvas)
  window.getControlsMode = getControlsMode
  window.subscribeOpenMenu = subscribeOpenMenu
  window.subscribeOpenAccount = subscribeOpenAccount
  // Dragging the logo on the visual moves it, on desktop and the mobile shell alike; it runs before the touch gestures (see logoDrag.ts).
  const { isLogoOnHead, getLogoCenter, dropLogo } = pipeline
  const isFollowing = (): boolean => {
    const { layers, people, video } = window.config
    return logoFollows(layers, people, video.clips, { canFind: canFindPeople(video.clips), isOnHead: isLogoOnHead() })
  }
  startLogoDrag({ canvas: pipeline.canvas, getOutline: pipeline.getLogoOutline, isFollowing, getCenter: getLogoCenter, onRelease: dropLogo })
  // The mouse wheel over the visual zooms it (the Scale setting, like a pinch).
  startWheelZoom(pipeline.canvas)
  window.getLogoOutline = pipeline.getLogoOutline
  // Owned here (not by a visualizer) so the frequency HUD keeps working in every layer combination.
  window.getBeatTimeline = beatMonitor.getTimeline
  window.getLastBeatTime = beatMonitor.getLastBeatTime
  window.getBeatTimes = beatMonitor.getBeatTimes
  window.getSongSection = sectionTracker.getState
  window.getTempo = tempoTracker.getReading
  window.getMusicalKey = keyReader.getKey
  window.getBeatGrid = beatGrid.getState
  const rhythmInput = (): { bandOnsets: ReadonlyArray<readonly number[]>; periodMs: number | null } => {
    const bpm = tempoTracker.getBpm()
    return { bandOnsets: beatMonitor.getBandOnsets(), periodMs: bpm === null ? null : 60000 / bpm }
  }
  window.getRhythmPattern = (): RhythmPattern | null => nameRhythm(rhythmInput())
  const rhythmLabeler = new RhythmLabeler()
  window.getRhythmLabel = (): RhythmLabel => rhythmLabeler.read(rhythmInput(), performance.now())
  window.getDrumHits = drumHits.getLastHits
  window.getRiser = riserSweepReads.wrap(riserDetector.getScore)
  window.getSweep = riserSweepReads.wrap(sweepDetector.getScore)
  window.getSnareRoll = (): RollLevel | null => snareRoll.current()
  window.getSectionHistory = sectionTracker.getHistory
  window.exportSectionLog = (): void => exportSectionLog(sectionTracker.getRecording())
  window.subscribeBeat = beatMonitor.subscribe
  window.measureBeatLag = lagProbe.measure
  window.getPerfData = () => {
    const { fps, frameMs } = medianFpsFromDeltas(frameDeltaMs)
    const now = performance.now()
    return {
      fps,
      frameMs,
      lag: { estimate: currentLag(), measurement: lagProbe.getLast(), measuring: lagProbe.isRunning() },
      quality: qualityController.getStatus(),
      stutters: { display: displayStutters.summary(now), video: videoStutters.summary(now) },
    }
  }
  analyze()
}

// The touch gestures run only while the mobile shell is active, and start or stop as it turns on or off (a rotation past its width).
// The long-press that opens the menu runs alongside them, and gestures pause while the menu sheet is open.
const startTouchGesturesOnShell = (canvas: HTMLCanvasElement): void => {
  let stop: (() => void) | null = null
  const sync = (): void => {
    if (isMobileShell() && !stop) {
      const stopGestures = startTouchController(canvas)
      const stopLongPress = startLongPressMenu(canvas)
      stop = () => {
        stopLongPress()
        stopGestures()
      }
    } else if (!isMobileShell() && stop) {
      stop()
      stop = null
    }
  }
  sync()
  subscribeMobileShell(sync)
  subscribeMenuOpen(() => setGesturesPaused(isMenuOpen()))
}

const setCanvasCursor = (cursor: string): void => {
  Array.from(document.getElementsByTagName('canvas')).forEach((canvas) => {
    canvas.style.cursor = cursor
  })
}

const hideCursorOnInactivity = (): void => {
  document.addEventListener('mousemove', () => {
    if (!forceMouseHide && document.getElementsByTagName('canvas').length > 0) {
      // Grab over the logo and grabbing while it is dragged (logoDrag.ts), the crosshair elsewhere.
      setCanvasCursor(getLogoCursor() ?? 'crosshair')

      clearTimeout(idleMouseTimer as number)
      idleMouseTimer = setTimeout(() => {
        // A held logo keeps its cursor however long the pointer rests.
        if (isLogoDragActive()) return
        setCanvasCursor('none')

        forceMouseHide = true
        setTimeout(() => {
          forceMouseHide = false
        }, 200)
      }, 1000)
    }
  })
}

// This function will be called in a loop for each frame
const analyze = (): void => {
  frameRequest = window.requestAnimationFrame(analyze)

  const now = performance.now()
  const displayGap = now - lastDisplayFrameTime
  lastDisplayFrameTime = now
  if (displayGap > 0 && displayGap < DISPLAY_GAP_MAX_MS) {
    qualityController.recordFrame(displayGap, now)
    displayStutters.record(now, displayGap)
    displayGapMs.push(displayGap)
    if (displayGapMs.length > FRAME_DELTA_SAMPLES) displayGapMs.shift()
  }

  // The cap limits drawing only; the beat detectors run on the worklet's frames and never skip. A new video frame is also drawn when it arrives if the cap's next draw is not close, so no frame is shown for longer than another.
  const { frameCapFps } = qualityController.getProfile()
  const sinceLastDraw = now - lastFrameTime
  if (frameCapFps !== null && !shouldDrawUnderCap(sinceLastDraw, frameCapFps, displayGap)) {
    if (!videoFrameSignal.isPending() || !shouldDrawForVideoFrame(sinceLastDraw, frameCapFps, displayGap)) return
  }
  videoFrameSignal.clear()

  perfProbe.frameStart()
  const deltaTime = now - lastFrameTime
  lastFrameTime = now

  // Ignore tab-background gaps and bogus zero-length intervals (Date had 1ms resolution; RAF can be sub-ms).
  if (deltaTime > 0 && deltaTime < FRAME_GAP_MS) {
    frameDeltaMs.push(deltaTime)
    if (frameDeltaMs.length > FRAME_DELTA_SAMPLES) frameDeltaMs.shift()
  }
  // Slower frames count here too, or the slowest devices would never report.
  if (deltaTime > 0 && deltaTime < DISPLAY_GAP_MAX_MS) {
    visitReport.frame({
      deltaMs: deltaTime,
      isSoundStarted: audioLifecycle?.isStarted() ?? false,
      hasHeardSound: !audioFeed.isSilent(),
      lastBeatAt: beatMonitor.getLastBeatTime(),
    })
  }

  // Analyse once per frame; every layer and HUD reads this same snapshot
  perfProbe.begin('audio')
  const visualizationData = audioFeed.tick(deltaTime)
  perfProbe.end('audio')

  // If the user hasnt clicked the page, the audio context wont be allowed to start automatically. On mobile AudioLifecycle retries on the next tap instead.
  // Not before the microphone has been asked for (a first visit).
  if (!mobileShell && audioLifecycle?.isStarted() && audioFeed.isSilent()) {
    idleSoundTimer++
    if (idleSoundTimer > 100) {
      console.info('retrying sound')
      idleSoundTimer = 0
      audioContext.resume()
    }
  }

  pipeline?.render(motionStepMs(deltaTime), visualizationData)
  perfProbe.frameEnd()
  if (pipeline) {
    noteStartupFrame(now)
    noteMeaningfulFrame(pipeline.allLayersShown())
    const people = peopleRegions.getState()
    if (people.phase === 'failed' && !people.isCameraFailure) reportProblem('people model failed')
  }
  const submittedAt = performance.now()
  lagProbe.frameSubmitted(submittedAt)
  frameWorkMs.push(submittedAt - now)
  if (frameWorkMs.length > FRAME_DELTA_SAMPLES) frameWorkMs.shift()
  if (endStartupLoad && --startupFramesLeft <= 0) {
    startupTimeline.mark('settled')
    void peopleRegions.prepareOffline()
    endStartupLoad()
    endStartupLoad = null
  }
}

// In a task of its own, so the requests this bundle has started (the first clip, the logo) go out before building the pipeline holds the
// main thread. The microphone and the capture worklet are asked for first, so they load while the pipeline is built. A page without WebGL
// still gets its UI and its audio: the error is logged and nothing else stops.
// A shared link's preset, or null to start on the default look: no link, one only a signed-in viewer can open, or too slow.
const waitForBootPreset = async (): Promise<BootPreset | null> => {
  if (!isPresetLink) return null
  const abort = new AbortController()
  const timer = window.setTimeout(() => abort.abort(), BOOT_PRESET_WAIT_MS)
  try {
    return await loadBootPreset(window.location.search, abort.signal)
  } catch (err: unknown) {
    if (!abort.signal.aborted) console.warn('The shared preset could not load before startup; starting on the default look', err)
    return null
  } finally {
    window.clearTimeout(timer)
  }
}

/** Resolves once what is in the page now has been drawn, or soon in a tab that draws nothing. */
const nextPaint = (): Promise<void> => new Promise((resolve) => {
  requestAnimationFrame(() => window.setTimeout(resolve, 0))
  window.setTimeout(resolve, 200)
})

/** The longest the tour's own logo is waited for, so a browser that is slow to open its storage doesn't hold the visuals back. */
const TOUR_LOGO_WAIT_MS = 1000

/** The logo uploaded on the tour, kept in this browser, or null without one. */
const readTourLogo = async (): Promise<Blob | null> => {
  try {
    return await Promise.race([
      resumeLogoStore.read(),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), TOUR_LOGO_WAIT_MS)),
    ])
  } catch (err: unknown) {
    console.warn('The tour\'s logo could not be read; starting without it', err)
    return null
  }
}

/**
 * The look of a tour that a reload cut off, to start on so the tour can go on (tour.ts picks it up once the UI is there). Null on any other
 * load: a shared link or a first visit, which have their own start, and a sign-up that left the save step, whose return saves the look
 * and ends the tour (usePendingPreset). A logo uploaded on the tour comes back with it.
 */
const readTourLook = async (): Promise<ReadPreset | null> => {
  const place = tourResume.read()
  if (!place) return null
  const pending = pendingPreset.read()
  if (isPresetLink || waitsForMicRequest || (pending !== null && isSigningUp(pending))) {
    tourResume.clear()
    return null
  }
  try {
    const look = readPreset(place.config)
    const image = place.hasLogo ? await readTourLogo() : null
    if (!image) {
      tourResume.markBooted(place)
      return look
    }
    // The image gets an address of this page's, as it had on the one that was reloaded.
    const url = URL.createObjectURL(image)
    tourResume.markBooted(place, { url, image })
    const { logo } = look.config
    return { ...look, config: { ...look.config, logo: { ...logo, sprite: { ...logo.sprite, value: [url] } } } }
  } catch (err: unknown) {
    console.warn('The tour\'s look could not be read; starting on the default look', err)
    tourResume.clear()
    return null
  }
}

const startVisualsOnBootPreset = async (): Promise<void> => {
  const linked = await waitForBootPreset()
  const preset = linked ?? await readTourLook()
  if (preset) {
    if (linked) bootOnPreset(linked.id, linked.config, linked.start.shape)
    else bootOnLook(preset.config, preset.start.shape)
    startupTimeline.mark('boot-preset')
    // Without WebGPU only the clips with saved outlines have people, and with Video off there is nobody to find, so there is nothing to wait for.
    const { layers, video, people } = preset.config
    const source = canShowPeople(video.clips) && usesPeopleMask(layers, people) ? peopleSourceKind(layers, video.clips) : null
    if (source) bootLoader.start({ source, clips: video.clips })
  }
  // A first visit lands on the loading screen, up before the visuals start so they never flash.
  if (waitsForMicRequest) {
    bootLoader.start({
      landing: {
        requestMicrophone: () => micRequest.request('landing'),
        startMicrophone: () => micRequest.startIfWaiting('landing'),
        markSeen: markOnboardingSeen,
        track: trackEvent,
      },
    })
    // Building the visuals holds the main thread for most of a second, so the landing is drawn first.
    await nextPaint()
  }
  try {
    startVisuals()
  } catch (err: unknown) {
    console.error('The visuals could not start:', err)
    reportProblem('visuals did not start')
    bootLoader.dismiss()
    // With no landing left to click, a first visit's microphone is asked for as at any other load.
    micRequest.startIfWaiting()
    return
  }
  // After the draw loop starts, so a page that loads hidden pauses it.
  audioLifecycle?.attach(document, window)
  if (preset) applyPresetStart(preset.start)
}

if (new URLSearchParams(window.location.search).get('masks') === '1') {
  void import(/* webpackChunkName: "mask-readout" */ './visualization/perf/mask-readout').then(({ startMaskReadout }) => startMaskReadout(() => ({ ...peopleRegions.getState(), model: peopleRegions.isLight() ? 'light' : 'full' })))
}

window.setTimeout(() => {
  initWithMicrophone()
  void startVisualsOnBootPreset()
}, 0)
