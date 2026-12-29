import * as THREE from 'three'

import { DEFAULT_ENABLED_BANDS } from 'beatsense'
import { isLogoDragActive, logoDragsBegun } from '../input/logoDrag'
import { TAP_SLOP_PX } from '../input/touchGestures'
import { tourEvents } from '../tour/tourEvents'
import { isMobileShell } from '../utils/useMobileShell'
import { CameraManager, cameraFollowSign } from './camera-manager'

/**
 * The camera the pointer, the camera pad and the arrow keys steer. There is one, whatever layers are in the stack: every Orbit layer is seen
 * through it, and its position also steers the Logo's lean and the Julia dive, so it keeps following the pointer with no Orbit at all.
 */
export class SteeredCamera {
  private readonly cameraManager = new CameraManager()
  private mouseTracking = false
  // The left-button press on the visual in progress, and whether it has moved far enough to be a drag.
  private mousePress: { x: number; y: number; dragging: boolean; drags: number } | null = null

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.cameraManager.init()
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

  getCamera = (): THREE.PerspectiveCamera => this.cameraManager.getCamera()

  /** Moves the camera toward the pointer, once per drawn frame. */
  step = (deltaTime: number): void => {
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
  }

  /** Where the camera has actually got to, in the camera pad's units (the camera's y is the pad's y inverted, and both axes flip when it moves away from the pad). */
  getTrailPosition = (): { x: number; y: number } => {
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
    toggle('dblclick', this.onDocumentDoubleClick)
    if (!enabled) this.mousePress = null
  }

  // The mouse steers like a finger on the mobile shell: a click sends the camera to that spot and a drag steers while the button
  // is held. Only a press that starts on the visual counts, so the sidebar, sliders and menus never move the view, and the
  // pointer just moving over the visual leaves it alone.
  private onDocumentMouseDown = (event: MouseEvent): void => {
    // The visual's own canvas, not any canvas: the config UI draws pictures on canvases of its own (the logo Type thumbnails).
    if (event.button !== 0 || event.target !== this.canvas) return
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
    this.steerByMouse(event)
  }

  private onDocumentMouseUp = (event: MouseEvent): void => {
    const press = this.mousePress
    this.mousePress = null
    // A press that became a drag of the logo ended that drag on this release; it does not steer.
    if (!press || event.button !== 0 || press.drags !== logoDragsBegun() || !this.mayMouseSteer()) return
    this.steerByMouse(event)
  }

  private steerByMouse = (event: MouseEvent): void => {
    this.cameraManager.updateMousePosition(event)
    tourEvents.emit({ type: 'steer', input: 'mouse' })
  }

  /** Puts the camera back in the center, like a double-click on the camera pad. It comes after both clicks have steered. */
  private onDocumentDoubleClick = (event: MouseEvent): void => {
    if (event.target !== this.canvas || !this.mayMouseSteer()) return
    this.cameraManager.setVirtualMousePosition(0, 0)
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
    // Also at the end of a range: the visitor has found the arrows.
    if (event.keyCode >= 37 && event.keyCode <= 40) tourEvents.emit({ type: 'steer', input: 'keys' })
  }
}
