import * as THREE from 'three'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import type { LayerId, LayerType } from '../../config/configDefaults'
import { type LayerSections, layerSections } from '../../config/layerSections'
import { getParticleCrossfadeDurationMs } from '../../config/visualizer.config'
import { isLayerOn, isTypeOn } from '../../config/layerStack'
import type { StoredShape } from '../../config/storedConfig'
import { QualityProfile } from '../../config/quality.config'
import type { ScreenPoint } from '../../input/logoDragGeometry'
import { stepDisplayedColor } from '../../config/displayedColor'
import { tourDimming } from '../../tour/tourDimming'
import { isMobileShell } from '../../utils/useMobileShell'
import { perfProbe, startupTimeline } from '../perf'
import { bootLoader } from '../../loader'
import { peopleRegions, PeopleView } from '../person-mask'
import { ProfileRamp, RampedValues } from '../profile-ramp'
import { QualityController } from '../quality-controller'
import { SteeredCamera } from '../steered-camera'
import { warmInBackground } from './background-warm'
import { compileScene, compileWithin } from './compile-scene'
import { LayerCompositor } from './compositor'
import type { Layer } from './layer'
import { LayerJoin } from './layer-join'
import { LayerSet } from './layer-set'
import { FractalLayer } from './fractal-layer'
import { LeavingConfig } from './leaving-config'
import { LogoLayer } from './logo-layer'
import { LogoMask } from './logo-mask'
import { OrbitLayer } from './orbit-layer'
import { Follow, PeopleFollow } from './people-follow'
import { effectsUseMask, targetOpacity, usesLean, usesOutlines, usesThirdEye, usesTunnel, wantsRegions } from './plan'
import { PostEffects } from './post-effects'
import { EyeDrop } from './eye-drop'
import { TunnelBend } from './tunnel-projection'
import { Crop, FULL_CROP } from './video-crop'
import { VideoLayer } from './video-layer'

export type LayerPipeline = {
  render: (deltaTime: number, audio: AudioSnapshot) => void
  /** True once every enabled layer has joined (see LayerJoin), so the look is complete apart from fades. */
  allLayersShown: () => boolean
  /** Where the camera pad's trailing dot sits: the front-most fractal's steering when no Orbit layer is on, else the orbit camera. */
  getCameraSteer: () => { x: number; y: number }
  /** The one canvas everything draws to (the mobile shell's touch gestures listen on it). */
  canvas: HTMLCanvasElement
  /** The front-most logo's outline on screen as fractions of the canvas (LogoLayer.getScreenOutline), or null while no Logo layer is in the stack, it is off, at opacity 0 or not drawn. */
  getLogoOutline: () => ScreenPoint[] | null
  /** Whether the Third eye has the logo off its stored place: on a head, or still easing back from one. */
  isLogoOnHead: () => boolean
  /** Where the middle of the front-most logo is drawn, in positionX and positionY's fractions, or null while none is. */
  getLogoCenter: () => ScreenPoint | null
  /** A drag took the logo off a head and is storing it where it is drawn: it is drawn at its stored position once `isStored` says the config has it (EyeDrop). */
  dropLogo: (isStored: () => boolean) => void
  dispose: () => void
}

// Layer types built ahead of their first join (see prebuildNext).
const PREBUILT_TYPES: LayerType[] = ['logo', 'fractal', 'orbit']
const COMPILE_POLL_MS = 50
// The longest a preset's people regions wait for the look to be complete (a slow clip), as long as the UI does (src/index.tsx).
const REGIONS_WAIT_MS = 4000
const PRELOAD_WAIT_MS = 10_000
const PRELOAD_IDLE_MS = 5000

/**
 * three (since r152) uploads a texture with no color space with UNPACK_COLORSPACE_CONVERSION_WEBGL set to NONE, so the browser skips an
 * image's or a video's own color conversion; r125 never set it, so the browser's default applied and the sprites, logo and clips showed
 * as they do in an <img> or <video>. Keeps the default for every upload.
 */
const keepBrowserColorConversion = (gl: WebGLRenderingContext | WebGL2RenderingContext): void => {
  const pixelStorei = gl.pixelStorei.bind(gl)
  gl.pixelStorei = (pname: GLenum, param: GLint | GLboolean): void =>
    pixelStorei(pname, pname === gl.UNPACK_COLORSPACE_CONVERSION_WEBGL ? gl.BROWSER_DEFAULT_WEBGL : param)
}

/**
 * One renderer and canvas; the layers in the stack (`layers.order`) draw to their own targets, composed in its order, then bloom and
 * shockwave. The layers are kept by id and follow the stack as it changes (LayerSet).
 */
export const createLayerPipeline = (quality: QualityController): LayerPipeline => {
  // Colors as three r125 drew them (the app's look was tuned there): Color setters take values as given, not as sRGB to convert, and
  // nothing is encoded on the way to the screen. Textures keep their default NoColorSpace, so they are sampled as stored.
  THREE.ColorManagement.enabled = false
  const renderer = new THREE.WebGLRenderer({ antialias: false })
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  // Checking a program for errors on its first use asks the GPU process for its logs, a round trip that waits behind every compile and
  // upload queued there (65 ms on the logo's first frame). The development build keeps the checks, so a shader error still shows.
  renderer.debug.checkShaderErrors = process.env.NODE_ENV === 'development'
  keepBrowserColorConversion(renderer.getContext())
  // three asks for this extension the first time it sets up a mipmapped texture, which is inside a frame; the first ask of a context is a
  // round trip to the GPU process that waits behind every compile queued there (81 ms in one startup). Asked here, the queue is empty.
  renderer.capabilities.getMaxAnisotropy()
  renderer.setClearColor(0x000000, 1)
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.domElement.style.position = 'fixed'
  renderer.domElement.style.inset = '0'
  document.body.appendChild(renderer.domElement)
  perfProbe.attachGl(renderer.getContext())
  perfProbe.addGauge('three.geometries', () => renderer.info.memory.geometries)
  perfProbe.addGauge('three.textures', () => renderer.info.memory.textures)
  perfProbe.addGauge('three.programs', () => renderer.info.programs?.length ?? 0)

  // One camera whatever the stack holds: the pad, the logo's lean and the fractal's dive follow it with no Orbit layer too.
  const camera = new SteeredCamera(renderer.domElement)
  let firstLayerShown = false
  const isOn = (id: LayerId): boolean => isLayerOn(window.config.layers, id)
  const isVisible = (id: LayerId): boolean => targetOpacity(window.config.layers.meta, id) > 0
  const isBuilt = (): boolean => true
  // What the tier sets on one layer; applied to every layer when the tier changes and to a new one as it is built.
  let profile: QualityProfile | null = null
  const ramped: Partial<RampedValues> = {}
  const applyRampedTo = (id: LayerId, layer: Layer, { fractalScale, logoBicubic }: Partial<RampedValues>): void => {
    if (fractalScale !== undefined && layer instanceof FractalLayer) compositor.setResolutionScale(id, fractalScale)
    if (logoBicubic !== undefined && layer instanceof LogoLayer) layer.setSmoothMagnification(logoBicubic)
  }
  const applyProfileTo = (layer: Layer, { fractalIterations, videoUploadFps, logoBloomCopies }: QualityProfile): void => {
    if (layer instanceof FractalLayer) layer.setMaxIterations(fractalIterations)
    if (layer instanceof VideoLayer) layer.setUploadFps(videoUploadFps)
    if (layer instanceof LogoLayer) layer.setBloomCap(logoBloomCopies)
  }
  // A layer that is fading out keeps the settings it was on with (LeavingConfig).
  const leaving = new LeavingConfig((id) => compositor.isShowing(id))
  const sectionsOf = (id: LayerId): LayerSections => layerSections(id, () => leaving.configFor(id))
  const stack = new LayerSet({
    video: (id) => new VideoLayer(renderer, sectionsOf(id), isOn(id), { compileSpill: (): Promise<void> => compositor.compileSpill() }),
    fractal: (id) => new FractalLayer(renderer, sectionsOf(id)),
    orbit: (id) => new OrbitLayer(renderer, sectionsOf(id), camera.getCamera()),
    logo: (id) => new LogoLayer(renderer, sectionsOf(id), () => !firstLayerShown),
  }, (id, layer) => {
    // The other fractal Types compile in the background, one at a time (see warm).
    if (layer instanceof FractalLayer) warm(layer.warmNext)
    if (!profile) return
    applyProfileTo(layer, profile)
    applyRampedTo(id, layer, ramped)
  })
  // What exists once takes the front-most enabled layer of its type.
  const steeringFractal = (): FractalLayer | null => stack.frontMost(FractalLayer, isOn)
  // A layer joins once what it shows has loaded and its programs have compiled, off the main thread (Layer.compile), so its first frame
  // never stalls on a compile. The composite compiles first: until then nothing joins and the frame is cleared black. The effect pass
  // (a much bigger program, with the bloom's) does not hold the layers back: until it has compiled the composite is drawn straight to
  // the screen (PostEffects), which looks the same while there is no beat, fold or wave yet.
  let baseCompiled = false
  const compiled = new Map<LayerId, boolean>()
  const isLoaded = (id: LayerId): boolean => stack.layers.get(id)?.isReady?.() !== false
  const canCompile = (id: LayerId): boolean => stack.layers.get(id)?.canCompile?.() ?? isLoaded(id)
  // Every enabled layer that can compile (canCompile, else once it has loaded) starts at once, in join order, so the first to join is first
  // in the GPU process's queue.
  const startCompiles = (): void => {
    stack.joinOrder.forEach((id) => {
      if (compiled.has(id) || !isOn(id)) return
      // Asking starts a layer's own loading work (the logo's tracing), here rather than in a later frame.
      isLoaded(id)
      if (!canCompile(id)) return
      const compile = stack.layers.get(id)?.compile
      if (!compile) {
        compiled.set(id, true)
        return
      }
      compiled.set(id, false)
      // A compile that throws, rejects or never settles must not keep the layer out: it joins and compiles on its first draw.
      const done = (): void => {
        compiled.set(id, true)
      }
      try {
        compileWithin(compile()).then(done, done)
      } catch {
        done()
      }
    })
  }
  const join = new LayerJoin(() => stack.joinOrder, (id) => {
    if (!isOn(id)) return 'off'
    // isLoaded first: asking is what starts a layer's own loading work (the logo's tracing), which must not wait for the base compile.
    return isLoaded(id) && baseCompiled && compiled.get(id) === true ? 'ready' : 'waiting'
  })
  // Where the people in the Video layer's picture are, with the picture that goes with them. Null until both are there, and then every region draws as Everywhere.
  let people: (PeopleView & { crop: Crop }) | null = null
  const compositor: LayerCompositor = new LayerCompositor(renderer, stack.layers, { isJoined: join.has, getPersonMask: () => people, isMaskStarting: peopleRegions.isStarting, isCovered: bootLoader.isCovering })
  // Behind the loading screen a region starts at once, since the screen is waiting for it. Otherwise a preset's region waits for the look to be
  // complete, like the UI: the model is a 32 MB download the first time and a big shader compile
  // every time, and either would hold up the first clip and the layers' own compiles.
  let isLookComplete = false
  void Promise.race([
    startupTimeline.reached('meaningful'),
    new Promise<void>((resolve) => window.setTimeout(resolve, REGIONS_WAIT_MS)),
  ]).then(() => {
    isLookComplete = true
  })
  // Any look is a click away from a region, so the model is downloaded once startup is over: after the preset list, or it would compete with
  // it. It only starts when a region asks. Not on a phone, which may be on mobile data (Safari does not say).
  if (!isMobileShell()) void Promise.race([
    startupTimeline.reached('presets'),
    new Promise<void>((resolve) => window.setTimeout(resolve, PRELOAD_WAIT_MS)),
  ]).then(() => window.requestIdleCallback?.(peopleRegions.preload, { timeout: PRELOAD_IDLE_MS }) ?? peopleRegions.preload())
  // Taken once, before anything draws, so the picture and its mask always change in the same frame. A layer that was switched off
  // keeps its region in use until it has faded out, or it would fill the frame on its way.
  const stepPeople = (deltaTime: number): void => {
    const { layers, people: peopleEffects } = window.config
    const { order, meta } = layers
    const video = stack.frontMost(VideoLayer, isBuilt)
    // A people effect uses the mask like a region does, and a trail or an outline that is fading out keeps it until it is gone.
    const usesMask = wantsRegions(order, meta) || effectsUseMask(layers, peopleEffects) || compositor.drawsRegions() || (video?.drawsTrail() ?? false) || effects.drawsOutlines()
    const isInUse = (isLookComplete || bootLoader.isCovering()) && usesMask
    const view = peopleRegions.step(isInUse, deltaTime, renderer.initTexture, video?.getPeopleSource() ?? null)
    video?.setPeopleView(view)
    // While Video changes what it plays, the outline comes and goes with its own picture.
    people = view && { ...view, strength: view.strength * (video?.stepOutline(deltaTime) ?? 1), crop: video?.getPeopleCrop() ?? FULL_CROP }
  }
  // The Third eye, Tunnel and Lean follow the head of the largest person: the logo sits on its forehead, the far end of the Orbit tunnel
  // and the fractal's center go behind it, and Orbit and the fractal tilt with the body. Each is added on top of what the layers do themselves, and with none on
  // nothing here touches them.
  const follow = new PeopleFollow()
  const tunnelBend = new TunnelBend()
  let leaning = false
  let eyed = false
  let tunnelling = false
  const eyeDrop = new EyeDrop()
  // A drag's drop that the config does not have yet: until it does, the logo would show at the position stored before.
  let dropping: (() => boolean) | null = null
  const stepDrop = (): void => {
    if (!dropping?.()) return
    dropping = null
    eyeDrop.drop()
  }
  let followed: Follow | null = null
  window.getPeopleFollow = () => followed
  const stepFollow = (deltaTime: number): void => {
    const { layers, people: peopleEffects } = window.config
    const isVideoOn = isTypeOn(layers, 'video')
    const settings = { thirdEye: isVideoOn && usesThirdEye(layers, peopleEffects), tunnel: isVideoOn && usesTunnel(layers, peopleEffects), lean: isVideoOn && usesLean(layers, peopleEffects) }
    const frame = people && { people: people.people, isMirrored: people.clip === null, source: people.clip, arrivedAt: people.arrivedAt, crop: people.crop }
    const aspect = window.innerWidth / Math.max(1, window.innerHeight)
    const crossfadeMs = getParticleCrossfadeDurationMs()
    followed = follow.step(deltaTime, settings, frame, { aspect, crossfadeMs })
    const { tunnel, lean, eye, head } = followed
    tunnelBend.apply(camera.getCamera(), tunnel.x, tunnel.y)
    const isTunnelling = tunnel.x !== 0 || tunnel.y !== 0
    if (isTunnelling || tunnelling) {
      tunnelling = isTunnelling
      stack.layers.forEach((layer) => {
        if (layer instanceof FractalLayer) layer.setTunnel(tunnel.x, tunnel.y)
      })
    }
    stepDrop()
    const placeAmount = eyeDrop.step(deltaTime, settings.thirdEye, eye, crossfadeMs)
    // The logo is drawn on the forehead, never written there: its stored position and size stay as they are.
    const thirdEye = eye !== 0 && head ? { head, amount: eye, placeAmount, aspect } : null
    if (thirdEye || eyed) {
      eyed = thirdEye !== null
      stack.layers.forEach((layer) => {
        if (layer instanceof LogoLayer) layer.setThirdEye(thirdEye)
      })
    }
    if (lean === 0 && !leaning) return
    leaning = lean !== 0
    stack.layers.forEach((layer) => {
      if (layer instanceof OrbitLayer || layer instanceof FractalLayer) layer.setLean(lean)
    })
  }
  perfProbe.addGauge('people.masksPerSecond', () => peopleRegions.getMaskRate() ?? 0)
  // The center of the visual: where the fractal's steering has got to while it is drawn (the center its own shockwave
  // ring expands from, so the post-processing wave stays on it), otherwise the Orbit camera's trail.
  const getVisualCenter = (): { x: number; y: number } => steeringFractal()?.getSteerPosition() ?? camera.getTrailPosition()
  const effects = new PostEffects(renderer, compositor.getScene(), compositor.getCamera(), getVisualCenter, () => followed?.tunnel ?? null, compositor.renderBehind, (target) => {
    const logo = stack.frontMost(LogoLayer, isVisible)
    if (logo) compositor.renderWithout(logo, target)
    else compositor.renderBehind(target)
  })
  // The logo's shape for its outline effects, read only while one of them is on or fading out.
  const logoMask = new LogoMask(renderer)
  compileWithin(compileScene(renderer, compositor.getScene(), compositor.getCamera()))
    .catch(() => undefined)
    .then(() => {
      baseCompiled = true
    })
  effects.compile(window.config.effects.glow.value).catch(() => undefined)
  window.triggerShockwave = effects.triggerShockwave
  window.setGlowLevel = effects.setGlowLevel
  // What is not on screen yet (the effect pass for the other Glow setting, then the other fractal Types) compiles one piece at a time
  // after startup, off the main thread like the layers.
  // The layers that are not in the stack yet are built first, one per step, so a hotkey, power button or preset that brings one in later
  // only attaches it instead of running its factory (the orbit's generation, the fractal's materials) inside a drawn frame. The video
  // layer is left out: it starts and stops its clips from events, is cheap to build, and has nothing to prepare. A join that comes before
  // its step has run builds the layer then (LayerSet.sync).
  const prebuildNext = (): Promise<boolean> => {
    const next = PREBUILT_TYPES.find((type) => !stack.layers.has(type))
    if (next) stack.build(next)
    return Promise.resolve(PREBUILT_TYPES.some((type) => !stack.layers.has(type)))
  }
  const backgroundSteps: (() => Promise<boolean>)[] = [prebuildNext, effects.warmNext]
  let stopBackgroundWarm: (() => void) | null = null
  const runBackgroundSteps = (): (() => void) => warmInBackground(() => {
    const [step] = backgroundSteps
    if (!step) return false
    return step().then((more) => {
      if (!more) backgroundSteps.shift()
      if (backgroundSteps.length > 0) return true
      stopBackgroundWarm = null
      return false
    })
  })
  // Starts the steps again when they had all run (a fractal added to a stack that had none).
  const warm = (step: () => Promise<boolean>): void => {
    backgroundSteps.push(step)
    stopBackgroundWarm ??= runBackgroundSteps()
  }
  stack.sync(window.config.layers.order)
  stopBackgroundWarm ??= runBackgroundSteps()
  startCompiles()
  // Between frames too, until every enabled layer has started: a layer whose image or first clip frame arrives starts compiling at once.
  const compilePoll = window.setInterval(() => {
    startCompiles()
    if (stack.joinOrder.every((id) => compiled.has(id) || !isOn(id))) window.clearInterval(compilePoll)
  }, COMPILE_POLL_MS)
  // The shape pad's bridge (the pad can live in a popup window, like the camera pad): the front-most enabled fractal, or one that is off when
  // none is on, so a shape can be picked before it is switched on.
  const padFractal = (): FractalLayer | null => steeringFractal() ?? stack.frontMost(FractalLayer, isBuilt)
  // The shape asked for (null is the slider's path) while no fractal can take it: the stack has not had one yet, or the one it had is still
  // fading out on the shape it was on with. The first frame that finds one gives it over.
  let pendingShape: StoredShape | null | undefined
  const givePendingShape = (): void => {
    const fractal = padFractal()
    if (pendingShape === undefined || !fractal || fractal.isLeaving()) return
    if (pendingShape) fractal.setShape(pendingShape.re, pendingShape.im)
    else fractal.clearShape()
    pendingShape = undefined
  }
  const askShape = (shape: StoredShape | null): void => {
    pendingShape = shape
    givePendingShape()
  }
  window.setJuliaShape = (re: number, im: number) => askShape({ re, im })
  window.getJuliaShape = () => padFractal()?.getShape() ?? null
  window.clearJuliaShape = () => askShape(null)
  window.getManualShape = () => (pendingShape === undefined ? padFractal()?.getManualShape() ?? null : pendingShape)

  // The tier sets how much each layer and effect spends; it is applied now and again whenever Auto or the user changes it. What would show as
  // a jump (the fractal's and the glow's resolution, the logo's filter) moves toward the new tier over a few tenths of a second instead
  // (see profile-ramp.ts, and the fractal's iteration cap eases on its own); the first tier applies at once.
  const ramp = new ProfileRamp()
  const applyRamped = (values: Partial<RampedValues>): void => {
    if (values.fractalScale === undefined && values.bloomScale === undefined && values.logoBicubic === undefined) return
    Object.assign(ramped, values)
    if (values.bloomScale !== undefined) effects.setBloomScale(values.bloomScale)
    stack.layers.forEach((layer, id) => applyRampedTo(id, layer, values))
  }
  const applyProfile = (_tier: unknown, next: QualityProfile): void => {
    profile = next
    applyRamped(ramp.setTarget(next))
    stack.layers.forEach((layer) => applyProfileTo(layer, next))
  }
  const unsubscribeQuality = quality.subscribe(applyProfile)
  quality.setVideoDropProvider(() => stack.frontMost(VideoLayer, isOn)?.getDropRate() ?? 0)
  quality.setMaskRateProvider(peopleRegions.getModelRate)

  const onResize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight)
    const { x, y } = renderer.getDrawingBufferSize(new THREE.Vector2())
    compositor.resize(x, y)
    camera.resize()
    effects.resize(window.innerWidth, window.innerHeight)
  }
  window.addEventListener('resize', onResize)

  return {
    allLayersShown: () => stack.joinOrder.every((id) => !isOn(id) || join.has(id)),
    render: (deltaTime, audio) => {
      const { order } = window.config.layers
      stack.sync(order)
      givePendingShape()
      leaving.record(order)
      stepPeople(deltaTime)
      stepFollow(deltaTime)
      startCompiles()
      join.beginFrame()
      if (!firstLayerShown && stack.joinOrder.some(join.has)) {
        firstLayerShown = true
        startupTimeline.mark('first-layer')
      }
      // The Color config's palette, saturation, phase and cycles ease over the crossfade time; every layer then draws with the same shown colors.
      stepDisplayedColor(deltaTime)
      applyRamped(ramp.step(deltaTime))
      if (baseCompiled) compositor.renderLayers(deltaTime, audio, stack.drawOrder, tourDimming.apply(window.config.layers, bootLoader.isLanding() ? 'logo' : null))
      perfProbe.begin('camera')
      camera.step(deltaTime)
      perfProbe.end('camera')
      if (!baseCompiled) {
        // Nothing has joined yet, so the picture is black either way; drawing the composite now would compile it on this frame.
        renderer.setRenderTarget(null)
        renderer.clear()
        return
      }
      // The outline effects are the Video layer's, so with it off they have nothing to draw on. Its opacity has no say: at 0% only they show.
      const { layers, people: peopleEffects } = window.config
      // The logo's are its own layer's: its picture this frame is shrunk to a mask, which they read as the people's read theirs.
      const logoLayer = stack.frontMost(LogoLayer, isVisible)
      const logoSettings = logoLayer?.getLogoSection() ?? null
      const readsLogo = logoLayer && ((logoSettings !== null && usesOutlines(logoSettings)) || effects.drawsLogoOutlines())
      const logoShape = logoMask.step(readsLogo ? compositor.getPictureOf(logoLayer) : null, logoSettings?.type.value === 'zoom')
      effects.render(audio, deltaTime, {
        settings: isTypeOn(layers, 'video') ? peopleEffects : null,
        frame: people && { cells: people.cells, isMirrored: people.clip === null, strength: people.strength, arrivedAt: people.arrivedAt, crop: people.crop },
      }, {
        settings: logoSettings,
        frame: logoShape && { cells: logoShape.cells, isMirrored: false, strength: 1, arrivedAt: logoShape.arrivedAt, crop: FULL_CROP, extent: logoShape.extent },
      })
    },
    canvas: renderer.domElement,
    getLogoOutline: () => stack.frontMost(LogoLayer, isVisible)?.getScreenOutline() ?? null,
    isLogoOnHead: () => eyed,
    getLogoCenter: () => stack.frontMost(LogoLayer, isVisible)?.getScreenCenter() ?? null,
    dropLogo: (isStored) => {
      dropping = isStored
    },
    getCameraSteer: () => (stack.frontMost(OrbitLayer, isOn) ? null : steeringFractal())?.getSteerPosition() ?? camera.getTrailPosition(),
    dispose: () => {
      stopBackgroundWarm?.()
      window.clearInterval(compilePoll)
      delete window.triggerShockwave
      delete window.setGlowLevel
      delete window.getPeopleFollow
      delete window.setJuliaShape
      delete window.getJuliaShape
      delete window.clearJuliaShape
      delete window.getManualShape
      window.removeEventListener('resize', onResize)
      unsubscribeQuality()
      quality.setVideoDropProvider(null)
      quality.setMaskRateProvider(null)
      effects.dispose()
      logoMask.dispose()
      compositor.dispose()
      peopleRegions.stop()
      camera.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
