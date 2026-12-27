import * as THREE from 'three'

import type { AudioSnapshot } from '../../audioanalysis/audio-snapshot'
import type { LogoConfigSection, UserConfigSection } from '../../config/configDefaults'
import type { LayerSections } from '../../config/layerSections'
import { logoHeading, shortestTurn } from '../../config/heading'
import { presetLoadCount } from '../../config/presetLoads'
import { getParticleCrossfadeDurationMs, MAX_CROSSFADE_GENERATIONS } from '../../config/visualizer.config'
import type { ScreenPoint } from '../../input/logoDragGeometry'
import { stepOpacity } from './fade'
import type { Layer } from './layer'
import { getBloomShape } from './logo-bloom'
import { LogoLook } from './logo-look'
import type { ThirdEye } from './third-eye'

type LeavingLook = { look: LogoLook; opacity: number }

// The settings that change the picture at once. Spin and Shake only change how it moves on from here, so they need no crossfade.
const PLACED_SETTINGS = ['sprite', 'threeD', 'lean', 'type', 'size', 'positionX', 'positionY'] as const
// A preset that starts the logo this far (radians) from where it points crossfades to it; closer, the turn is too small to see.
const SAME_BEARING = 0.02
const ZOOM_SETTINGS = ['focusX', 'focusY'] as const
const BLOOM_SETTINGS = ['bloomCopies', 'bloomShrink', 'bloomReach', 'bloomTwist', 'bloomCycle'] as const

/** Whether two logo sections draw a different picture. The Zoom and Bloom settings count only for the Types that read them. */
export const looksDifferent = (from: LogoConfigSection, to: LogoConfigSection): boolean => {
  if (from === to) return false
  const type = to.type.value
  const settings = [...PLACED_SETTINGS, ...(type === 'zoom' ? ZOOM_SETTINGS : []), ...(getBloomShape(type) ? BLOOM_SETTINGS : [])]
  return settings.some((setting) => String(from[setting].value) !== String(to[setting].value))
}

/**
 * Logo as a layer. What it draws is a LogoLook, which follows the config live. A preset load that changes the logo makes a new look: the
 * old one keeps the settings it had and fades out while the new one fades in, so neither is ever drawn with the other's. A single setting
 * changed by hand stays within the look (the Type picker has its own fade there).
 */
export class LogoLayer implements Layer {
  private look: LogoLook
  private opacity = 1
  /** Older looks still fading out, oldest first. */
  private leaving: LeavingLook[] = []
  /** What the last frame was drawn with. */
  private drawn: { logo: LogoConfigSection; user: UserConfigSection }
  private seenLoads = presetLoadCount()
  private seenPlacements = logoHeading.placements
  private smoothMagnification: number | null = null
  private bloomCap: number | null = null
  private eye: ThirdEye | null = null

  /** The logo section this layer draws from, for what is drawn around the logo by others (its outline effects). */
  getLogoSection = (): LogoConfigSection => this.sections.logo

  // Its opaque caps and walls hide the far face and the inside of the 3D solid.
  readonly needsDepth = true

  /** `traceInline` says whether a new image's sides may be traced on the main thread (true while no layer is on screen yet). */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly sections: LayerSections<'logo'>,
    private readonly traceInline: () => boolean = () => false,
  ) {
    this.look = new LogoLook(renderer, sections, traceInline)
    this.drawn = { logo: sections.logo, user: sections.user }
  }

  isReady = (): boolean => this.look.isReady()

  canCompile = (): boolean => this.look.canCompile()

  compile = (): Promise<void> => this.look.compile()

  render = (target: THREE.WebGLRenderTarget, deltaTime: number, audio: AudioSnapshot): void => {
    this.followPreset()
    const gone = this.stepFade(deltaTime)
    this.renderer.setRenderTarget(target)
    // Transparent, not black: the compositor covers what is behind the logo by its alpha (the `over` blend).
    this.renderer.setClearColor(0x000000, 0)
    this.renderer.clear()
    this.leaving.forEach(({ look, opacity }) => look.draw(deltaTime, audio, opacity))
    if (this.opacity > 0) this.look.draw(deltaTime, audio, this.opacity)
    this.renderer.setClearColor(0x000000, 1)
    this.renderer.setRenderTarget(null)
    // After the draw, so the programs the looks share always have a user.
    gone.forEach(({ look }) => look.dispose())
  }

  /** Back from hidden: nothing of what it was before may show. */
  onShown = (): void => {
    this.seenLoads = presetLoadCount()
    this.seenPlacements = logoHeading.placements
    this.drawn = { logo: this.sections.logo, user: this.sections.user }
    this.leaving.forEach(({ look }) => look.dispose())
    this.leaving = []
    this.opacity = 1
    this.look.settle()
  }

  /** See LogoLook.setSmoothMagnification. */
  setSmoothMagnification = (amount: number): void => {
    this.smoothMagnification = amount
    this.eachLook((look) => look.setSmoothMagnification(amount))
  }

  /** See LogoLook.setThirdEye. */
  setThirdEye = (eye: ThirdEye | null): void => {
    this.eye = eye
    this.eachLook((look) => look.setThirdEye(eye))
  }

  /** The most copies the Bloom draws, from the Quality tier. */
  setBloomCap = (copies: number): void => {
    this.bloomCap = copies
    this.eachLook((look) => look.setBloomCap(copies))
  }

  getScreenCenter = (): ScreenPoint | null => this.look.getScreenCenter()

  getScreenOutline = (): ScreenPoint[] | null => this.look.getScreenOutline()

  resize = (): void => this.eachLook((look) => look.resize())

  dispose = (): void => {
    this.eachLook((look) => look.dispose())
    this.leaving = []
  }

  private eachLook = (apply: (look: LogoLook) => void): void => {
    this.leaving.forEach(({ look }) => apply(look))
    apply(this.look)
  }

  private followPreset = (): void => {
    const { logo, user } = this.sections
    const loads = presetLoadCount()
    const { placements } = logoHeading
    const isTurned = placements !== this.seenPlacements && Math.abs(shortestTurn(this.look.getBearing(), logoHeading.requested)) > SAME_BEARING
    if (loads !== this.seenLoads && (isTurned || looksDifferent(this.drawn.logo, logo))) this.startCrossfade()
    this.seenPlacements = placements
    this.seenLoads = loads
    this.drawn = { logo, user }
  }

  private startCrossfade = (): void => {
    const outgoing = this.look
    const incoming = new LogoLook(this.renderer, this.sections, this.traceInline, outgoing)
    if (this.smoothMagnification !== null) incoming.setSmoothMagnification(this.smoothMagnification)
    if (this.bloomCap !== null) incoming.setBloomCap(this.bloomCap)
    incoming.setThirdEye(this.eye)
    outgoing.freeze(this.drawn)
    // One that never got to show (its image was still loading) has nothing to fade out.
    if (this.opacity > 0) this.leaving.push({ look: outgoing, opacity: this.opacity })
    else outgoing.dispose()
    while (this.leaving.length > MAX_CROSSFADE_GENERATIONS - 1) this.leaving.shift()?.look.dispose()
    this.look = incoming
    this.opacity = 0
  }

  /** Moves the fade on and returns the looks that are gone. The old look stays until the new one's image is ready to draw. */
  private stepFade = (deltaTime: number): LeavingLook[] => {
    if (this.leaving.length === 0 && this.opacity >= 1) return []
    if (this.opacity === 0 && !this.look.isReady()) return []
    const durationMs = getParticleCrossfadeDurationMs()
    this.opacity = stepOpacity(this.opacity, 1, deltaTime, durationMs)
    const stepped = this.leaving.map(({ look, opacity }) => ({ look, opacity: stepOpacity(opacity, 0, deltaTime, durationMs) }))
    this.leaving = stepped.filter(({ opacity }) => opacity > 0)
    return stepped.filter(({ opacity }) => opacity <= 0)
  }
}
