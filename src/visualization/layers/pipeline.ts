import * as THREE from 'three'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import type { LayerKey } from '../../config/configDefaults'
import { QualityProfile } from '../../config/quality.config'
import type { ScreenPoint } from '../../input/logoDragGeometry'
import { stepDisplayedColor } from '../../config/displayedColor'
import { perfProbe, startupTimeline } from '../perf'
import { ProfileRamp, RampedValues } from '../profile-ramp'
import { QualityController } from '../quality-controller'
import { warmInBackground } from './background-warm'
import { compileScene, compileWithin } from './compile-scene'
import { LayerCompositor } from './compositor'
import type { Layer } from './layer'
import { LayerJoin } from './layer-join'
import { FractalLayer } from './fractal-layer'
import { LogoLayer } from './logo-layer'
import { OrbitLayer } from './orbit-layer'
import { targetOpacity } from './plan'
import { PostEffects } from './post-effects'
import { VideoLayer } from './video-layer'

export type LayerPipeline = {
  render: (deltaTime: number, audio: AudioSnapshot) => void
  /** True once every enabled layer has joined (see LayerJoin), so the look is complete apart from fades. */
  allLayersShown: () => boolean
  /** Where the camera pad's trailing dot sits: the fractal's steering when it is the only camera-driven layer, else the orbit camera. */
  getCameraSteer: () => { x: number; y: number }
  /** The one canvas everything draws to (the mobile shell's touch gestures listen on it). */
  canvas: HTMLCanvasElement
  /** The logo's outline on screen as fractions of the canvas (LogoLayer.getScreenOutline), or null while the Logo layer is off, at opacity 0 or not drawn. */
  getLogoOutline: () => ScreenPoint[] | null
  dispose: () => void
}

const JOIN_ORDER: LayerKey[] = ['logo', 'fractal', 'orbit', 'video']
const COMPILE_POLL_MS = 50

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

/** One renderer and canvas; Video, Orbit, Fractal and Logo draw to their own targets, composed in `layers.order`, then bloom and shockwave. */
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

  const orbit = new OrbitLayer(renderer)
  const fractal = new FractalLayer(renderer)
  const video = new VideoLayer(renderer)
  let firstLayerShown = false
  const logo = new LogoLayer(renderer, () => !firstLayerShown)
  // The logo comes first (it is ready soonest and is what the visitor recognizes), then the fractal and the orbit, and the video once its
  // clip has its first frame; one per frame, each fading in.
  const layers: Record<LayerKey, Layer> = { orbit, fractal, video, logo }
  // A layer joins once what it shows has loaded and its programs have compiled, off the main thread (Layer.compile), so its first frame
  // never stalls on a compile. The composite compiles first: until then nothing joins and the frame is cleared black. The effect pass
  // (a much bigger program, with the bloom's) does not hold the layers back: until it has compiled the composite is drawn straight to
  // the screen (PostEffects), which looks the same while there is no beat, fold or wave yet.
  let baseCompiled = false
  const compiled = new Map<LayerKey, boolean>()
  const isLoaded = (key: LayerKey): boolean => layers[key].isReady?.() !== false
  const canCompile = (key: LayerKey): boolean => layers[key].canCompile?.() ?? isLoaded(key)
  // Every enabled layer that can compile (canCompile, else once it has loaded) starts at once, in join order, so the first to join is first
  // in the GPU process's queue.
  const startCompiles = (): void => {
    JOIN_ORDER.forEach((key) => {
      if (compiled.has(key) || !window.config.layers.meta[key].enabled.value) return
      // Asking starts a layer's own loading work (the logo's tracing), here rather than in a later frame.
      isLoaded(key)
      if (!canCompile(key)) return
      const compile = layers[key].compile
      if (!compile) {
        compiled.set(key, true)
        return
      }
      compiled.set(key, false)
      // A compile that throws, rejects or never settles must not keep the layer out: it joins and compiles on its first draw.
      const done = (): void => {
        compiled.set(key, true)
      }
      try {
        compileWithin(compile()).then(done, done)
      } catch {
        done()
      }
    })
  }
  const join = new LayerJoin(JOIN_ORDER, (key) => {
    if (!window.config.layers.meta[key].enabled.value) return 'off'
    // isLoaded first: asking is what starts a layer's own loading work (the logo's tracing), which must not wait for the base compile.
    return isLoaded(key) && baseCompiled && compiled.get(key) === true ? 'ready' : 'waiting'
  })
  const compositor = new LayerCompositor(renderer, layers, { isJoined: join.has })
  // The center of the visual: where the fractal's steering has got to while it is drawn (the center its own shockwave
  // ring expands from, so the post-processing wave stays on it), otherwise the Orbit camera's trail.
  const getVisualCenter = (): { x: number; y: number } =>
    window.config.layers.meta.fractal.enabled.value ? fractal.getSteerPosition() : orbit.getCameraTrailPosition()
  const effects = new PostEffects(renderer, compositor.getScene(), compositor.getCamera(), getVisualCenter)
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
  const backgroundSteps: (() => Promise<boolean>)[] = [effects.warmNext, fractal.warmNext]
  startCompiles()
  // Between frames too, until every enabled layer has started: a layer whose image or first clip frame arrives starts compiling at once.
  const compilePoll = window.setInterval(() => {
    startCompiles()
    if (JOIN_ORDER.every((key) => compiled.has(key) || !window.config.layers.meta[key].enabled.value)) window.clearInterval(compilePoll)
  }, COMPILE_POLL_MS)
  const stopBackgroundWarm = warmInBackground(() => {
    const [step] = backgroundSteps
    if (!step) return false
    return step().then((more) => {
      if (!more) backgroundSteps.shift()
      return backgroundSteps.length > 0
    })
  })

  // The tier sets how much each layer and effect spends; it is applied now and again whenever Auto or the user changes it. What would show as
  // a jump (the fractal's and the glow's resolution, the logo's filter) moves toward the new tier over a few tenths of a second instead
  // (see profile-ramp.ts, and the fractal's iteration cap eases on its own); the first tier applies at once.
  const ramp = new ProfileRamp()
  const applyRamped = ({ fractalScale, bloomScale, logoBicubic }: Partial<RampedValues>): void => {
    if (fractalScale !== undefined) compositor.setResolutionScale('fractal', fractalScale)
    if (bloomScale !== undefined) effects.setBloomScale(bloomScale)
    if (logoBicubic !== undefined) logo.setSmoothMagnification(logoBicubic)
  }
  const applyProfile = (_tier: unknown, profile: QualityProfile): void => {
    applyRamped(ramp.setTarget(profile))
    fractal.setMaxIterations(profile.fractalIterations)
    video.setUploadFps(profile.videoUploadFps)
    logo.setBloomCap(profile.logoBloomCopies)
  }
  const unsubscribeQuality = quality.subscribe(applyProfile)
  quality.setVideoDropProvider(video.getDropRate)

  const onResize = (): void => {
    renderer.setSize(window.innerWidth, window.innerHeight)
    const { x, y } = renderer.getDrawingBufferSize(new THREE.Vector2())
    compositor.resize(x, y)
    effects.resize(window.innerWidth, window.innerHeight)
  }
  window.addEventListener('resize', onResize)

  return {
    allLayersShown: () => JOIN_ORDER.every((key) => !window.config.layers.meta[key].enabled.value || join.has(key)),
    render: (deltaTime, audio) => {
      startCompiles()
      join.beginFrame()
      if (!firstLayerShown && JOIN_ORDER.some(join.has)) {
        firstLayerShown = true
        startupTimeline.mark('first-layer')
      }
      // The Color config's palette, saturation, phase and cycles ease over the crossfade time; every layer then draws with the same shown colors.
      stepDisplayedColor(deltaTime)
      applyRamped(ramp.step(deltaTime))
      if (baseCompiled) compositor.renderLayers(deltaTime, audio, window.config.layers)
      perfProbe.begin('camera')
      orbit.stepCamera(deltaTime)
      perfProbe.end('camera')
      if (!baseCompiled) {
        // Nothing has joined yet, so the picture is black either way; drawing the composite now would compile it on this frame.
        renderer.setRenderTarget(null)
        renderer.clear()
        return
      }
      effects.render(audio)
    },
    canvas: renderer.domElement,
    getLogoOutline: () => (targetOpacity(window.config.layers.meta, 'logo') > 0 ? logo.getScreenOutline() : null),
    getCameraSteer: () => {
      const { orbit: orbitMeta, fractal: fractalMeta } = window.config.layers.meta
      return !orbitMeta.enabled.value && fractalMeta.enabled.value ? fractal.getSteerPosition() : orbit.getCameraTrailPosition()
    },
    dispose: () => {
      stopBackgroundWarm()
      window.clearInterval(compilePoll)
      delete window.triggerShockwave
      delete window.setGlowLevel
      window.removeEventListener('resize', onResize)
      unsubscribeQuality()
      quality.setVideoDropProvider(null)
      effects.dispose()
      compositor.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
