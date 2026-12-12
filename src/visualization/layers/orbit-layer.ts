import * as THREE from 'three'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import { DEFAULT_ENABLED_BANDS } from 'beatsense'
import { isMobileShell } from '../../utils/useMobileShell'
import { isLogoDragActive, logoDragsBegun } from '../../input/logoDrag'
import { TAP_SLOP_PX } from '../../input/touchGestures'
import { getParticleCrossfadeDurationMs, MAX_CROSSFADE_GENERATIONS } from '../../config/visualizer.config'
import { CameraManager, cameraFollowSign } from '../camera-manager'
import { compileScene } from './compile-scene'
import { HopalongVisualizer } from '../hopalong-visualizer'
import { Layer } from './layer'

type ParticleCrossfade = {
  outgoing: HopalongVisualizer
  elapsedMs: number
  durationMs: number
}

/**
 * Orbit (Hopalong particles) as a layer. Owns the orbit camera and the particle crossfades between generations. Bloom
 * and shockwave run once on the final composite.
 */
export class OrbitLayer implements Layer {
  private readonly cameraManager = new CameraManager()
  private visualizer = new HopalongVisualizer()
  /** Older generations still fading out, oldest first. */
  private crossfades: ParticleCrossfade[] = []
  /** Current (newest) visualizer's own fade-in progress. */
  private incomingElapsedMs = getParticleCrossfadeDurationMs()
  private mouseTracking = false
  // The left-button press on the visual in progress, and whether it has moved far enough to be a drag.
  private mousePress: { x: number; y: number; dragging: boolean; drags: number } | null = null

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.cameraManager.init()
    this.visualizer.init()
    window.setVirtualCameraPosition = (x: number, y: number) => this.cameraManager.setVirtualMousePosition(x, y)
    window.getVirtualCameraPosition = () => ({ x: this.cameraManager.mouseX, y: this.cameraManager.mouseY })
    // The mobile shell's touch steering (input/touchController.ts) goes through the same path as the mouse.
    window.steerCameraTo = (point: { clientX: number; clientY: number }) => this.cameraManager.updateMousePosition(point)
    // Which bands can set off a beat; the Frequency HUD changes it (and a saved selection replaces it).
    window.enabledFreqBands = [...DEFAULT_ENABLED_BANDS]
    window.setCameraMouseTracking = this.setMouseTracking
    this.setMouseTracking(true)
    document.addEventListener('keydown', this.onKeyDown)
  }

  compile = (): Promise<void> => compileScene(this.renderer, this.visualizer.getScene(), this.cameraManager.getCamera())

  render = (target: THREE.WebGLRenderTarget, deltaTime: number, audio: AudioSnapshot): void => {
    if (this.particleConfigChanged()) this.startCrossfade()
    this.visualizer.update(deltaTime, audio)
    this.crossfades.forEach((cf) => cf.outgoing.update(deltaTime, audio))
    this.advanceCrossfades(deltaTime)
    this.renderer.setRenderTarget(target)
    this.renderer.setClearColor(0x000000, 1)
    this.renderer.clear()
    this.renderer.render(this.visualizer.getScene(), this.cameraManager.getCamera())
    this.renderer.setRenderTarget(null)
  }

  /**
   * Moves the camera toward the pointer. The pipeline calls this every frame, not only while Orbit draws: the camera
   * position also steers the Logo's lean and the Julia dive, so it has to keep following the pointer with Orbit off.
   */
  stepCamera = (deltaTime: number): void => {
    this.cameraManager.manageCameraPosition(deltaTime)
  }

  resize = (): void => {
    this.cameraManager.onResize()
  }

  dispose = (): void => {
    this.setMouseTracking(false)
    document.removeEventListener('keydown', this.onKeyDown)
    delete window.setCameraMouseTracking
    delete window.setVirtualCameraPosition
    delete window.getVirtualCameraPosition
    delete window.steerCameraTo
    this.crossfades.forEach(this.finalizeOutgoing)
    this.crossfades = []
    this.visualizer.destroyVisualization()
  }

  /** Where the camera has actually got to, in the camera pad's units (the camera's y is the pad's y inverted, and both axes flip when it moves away from the pad). */
  getCameraTrailPosition = (): { x: number; y: number } => {
    const { position } = this.cameraManager.getCamera()
    const follow = cameraFollowSign()
    return { x: follow * position.x, y: -follow * position.y }
  }

  /**
   * Whether the mouse steers the camera. Only a click or drag on the visual steers, so it stays on with the expanded config window
   * open too. Removes the listeners, so they cost nothing while off.
   */
  private setMouseTracking = (enabled: boolean): void => {
    if (enabled === this.mouseTracking) return
    this.mouseTracking = enabled
    const toggle = enabled ? document.addEventListener.bind(document) : document.removeEventListener.bind(document)
    toggle('mousedown', this.onDocumentMouseDown)
    toggle('mousemove', this.onDocumentMouseMove)
    toggle('mouseup', this.onDocumentMouseUp)
    if (!enabled) this.mousePress = null
  }

  private particleConfigChanged = (): boolean => {
    const particleSection: Record<string, { value: unknown }> = window.config.particle
    const visualizer = this.visualizer as unknown as Record<string, unknown>
    return Object.keys(particleSection).some((setting) => visualizer[setting] !== particleSection[setting]?.value)
  }

  /**
   * Particle Config changes require rebuilding the particle system from scratch (new
   * geometry/material per particle), so we can't tween the old system into the new one --
   * instead run both simultaneously, reparented into the same live scene, and crossfade
   * their opacity so there's never a frame where particles are just gone. Up to
   * MAX_CROSSFADE_GENERATIONS generations (1 incoming + N-1 still-fading outgoing) can be
   * alive at once, each fading out independently on its own timeline, rather than always
   * truncating whatever was fading when the next change lands.
   */
  private startCrossfade = (): void => {
    // Adding a new generation would exceed the cap -- force-finish the oldest still-fading
    // one(s) immediately to make room, rather than growing the list unbounded.
    while (this.crossfades.length >= MAX_CROSSFADE_GENERATIONS - 1) {
      this.finalizeOutgoing(this.crossfades.shift()!)
    }

    const outgoing = this.visualizer
    // It may still be mid-fade-in itself -- snap to full opacity before demoting it to an
    // outgoing generation, so its own fade-out starts from fully visible instead of jumping
    // from wherever its fade-in had gotten to.
    this.setParticleOpacity(outgoing, 1)
    // window.config already reflects the incoming preset by the time this runs, and outgoing
    // still polls it (updateOrbit()'s interval, switcheroo's regenerate) -- freeze it so it
    // fades out its own last shape instead of reshaping itself around the new preset's orbit
    // params mid-fade.
    outgoing.freezeConfig()
    const incoming = new HopalongVisualizer()
    incoming.init()

    // THREE.Object3D#add() reparents automatically. Every particle object currently alive --
    // outgoing's own plus every still-fading older generation's -- needs to move into the new
    // incoming's scene, since that's the only scene that gets rendered; a generation left
    // behind in an intermediate visualizer's scene would stop being rendered.
    const liveObjects = [outgoing, ...this.crossfades.map((cf) => cf.outgoing)].flatMap((v) => v.objects)
    liveObjects.forEach((obj) => incoming.scene.add(obj))
    this.setParticleOpacity(incoming, 0)

    this.visualizer = incoming
    this.incomingElapsedMs = 0
    this.crossfades.push({ outgoing, elapsedMs: 0, durationMs: getParticleCrossfadeDurationMs() })
  }

  private advanceCrossfades = (deltaTime: number): void => {
    const incomingDurationMs = getParticleCrossfadeDurationMs()
    if (this.incomingElapsedMs < incomingDurationMs) {
      this.incomingElapsedMs = Math.min(incomingDurationMs, this.incomingElapsedMs + deltaTime)
      this.setParticleOpacity(this.visualizer, this.incomingElapsedMs / incomingDurationMs)
    }

    this.crossfades = this.crossfades.filter((cf) => {
      cf.elapsedMs += deltaTime
      const t = Math.min(1, cf.elapsedMs / cf.durationMs)
      this.setParticleOpacity(cf.outgoing, 1 - t)
      if (t < 1) return true
      this.finalizeOutgoing(cf)
      return false
    })
  }

  private finalizeOutgoing = (cf: ParticleCrossfade): void => {
    // Move the outgoing particle systems back into their own (unrendered) scene so
    // outgoing.destroyVisualization()'s disposeScene() can dispose their geometry/material/
    // textures through its existing traversal, instead of duplicating that logic here.
    cf.outgoing.objects.forEach((obj) => cf.outgoing.scene.add(obj))
    cf.outgoing.destroyVisualization()
  }

  private setParticleOpacity = (visualizer: HopalongVisualizer, opacity: number): void => {
    visualizer.objects.forEach((obj) => {
      obj.myMaterial.opacity = opacity
    })
  }

  // The mouse steers like a finger on the mobile shell: a click sends the camera to that spot and a drag steers while the button
  // is held. Only a press that starts on the visual counts, so the sidebar, sliders and menus never move the view, and the
  // pointer just moving over the visual leaves it alone.
  private onDocumentMouseDown = (event: MouseEvent): void => {
    // The visual's own canvas, not any canvas: the config UI draws pictures on canvases of its own (the logo Type thumbnails).
    if (event.button !== 0 || event.target !== this.renderer.domElement) return
    // A press while the logo is held is the logo's.
    if (isLogoDragActive()) return
    // A click on the logo steers too; if the press turns into a drag of the logo (moved or held), the logo has it (logoDragsBegun).
    this.mousePress = { x: event.clientX, y: event.clientY, dragging: false, drags: logoDragsBegun() }
  }

  private onDocumentMouseMove = (event: MouseEvent): void => {
    const press = this.mousePress
    if (press && press.drags !== logoDragsBegun()) {
      // The press grabbed the logo (moved or held on it): from here it is the logo's.
      this.mousePress = null
      return
    }
    if (!press || !this.mayMouseSteer()) return
    // The left button is the lowest bit of `buttons`: released outside the window, so the press is over.
    if (event.buttons % 2 === 0) {
      this.mousePress = null
      return
    }
    if (!press.dragging && Math.hypot(event.clientX - press.x, event.clientY - press.y) < TAP_SLOP_PX) return
    press.dragging = true
    this.cameraManager.updateMousePosition(event)
  }

  private onDocumentMouseUp = (event: MouseEvent): void => {
    const press = this.mousePress
    this.mousePress = null
    // A press that became a drag of the logo ended that drag on this release; it does not steer.
    if (!press || event.button !== 0 || press.drags !== logoDragsBegun() || !this.mayMouseSteer()) return
    this.cameraManager.updateMousePosition(event)
  }

  private mayMouseSteer = (): boolean =>
    // On the mobile shell touches steer through the touch controller; the mouse events a browser makes up from a touch would
    // steer twice. A drag on the logo moves the logo, not the view (mouse events cannot be cancelled from the pointer events).
    !isMobileShell() && !isLogoDragActive()

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.keyCode === 38 && window.config.user.speed.value < window.config.user.speed.max)
      window.config.user.speed.value += 0.5
    else if (event.keyCode === 40 && window.config.user.speed.value > window.config.user.speed.min)
      window.config.user.speed.value -= 0.5
    else if (event.keyCode === 39 && window.config.user.rotationSpeed.value < window.config.user.rotationSpeed.max)
      window.config.user.rotationSpeed.value += 0.25
    else if (event.keyCode === 37 && window.config.user.rotationSpeed.value > window.config.user.rotationSpeed.min)
      window.config.user.rotationSpeed.value -= 0.25
  }
}
