import './loader.css'

import { cameraSource } from '../visualization/camera-source'
import { startupTimeline } from '../visualization/perf/startup'
import { peopleRegions, type PeopleSourceKind, type RegionsHold } from '../visualization/person-mask'
import { LoaderProgress } from './progress'
import { letterLook } from './title-look'

const TITLE = 'FRACTALEYEZ'
const EYE_URL = '/fractaleye.png'
const SLICES = 26
/** The eye's thickness against its size, as the 3D logo's (DEPTH_FRACTION in logo-layer.ts). */
const DEPTH = 0.1
/** How long the finished title stays before it fades. */
const REST_MS = 200
/** As long as the fade in loader.css, with a little to spare. */
const FADE_MS = 1000
/** With the regions ready, how long to wait for a layer that is slow to load before showing the visual without it. */
const LAYERS_WAIT_MS = 8000
/** A camera that takes longer than this to start is waiting for the viewer's answer. One already allowed is quicker. */
const CAMERA_PROMPT_MS = 1500

const wait = (ms: number): Promise<void> => new Promise((resolve) => {
  window.setTimeout(resolve, ms)
})

const element = (className: string, ...children: Node[]): HTMLDivElement => {
  const node = document.createElement('div')
  node.className = className
  node.append(...children)
  return node
}

const createLetter = (letter: string): HTMLSpanElement => {
  const node = document.createElement('span')
  node.className = 'loader__letter'
  node.textContent = letter
  return node
}

const createSlice = (index: number): HTMLImageElement => {
  const image = document.createElement('img')
  const isFace = index === 0 || index === SLICES - 1
  image.className = isFace ? 'loader__slice' : 'loader__slice loader__slice--side'
  // As index.html preloads it, so it is not fetched twice.
  image.crossOrigin = 'anonymous'
  image.src = EYE_URL
  image.alt = ''
  image.style.setProperty('--depth', String((index / (SLICES - 1) - 0.5) * DEPTH))
  return image
}

const prefersReducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The loading screen for a page opened on a preset with a people region: its picture is wrong until the people model runs, so the title and
 * the spinning eye cover it until then, and it fades in finished. It also gives way when the regions cannot run (PeopleRegions.hold), so
 * nobody is left looking at it. The landing page is meant to use the same title and eye.
 */
export class BootLoader {
  private root: HTMLDivElement | null = null
  private status = element('loader__status')
  private letters: HTMLSpanElement[] = []
  private hold: RegionsHold | null = null
  private readonly progress = new LoaderProgress()
  private isDone = false
  private isCovered = false
  private frame = 0
  private lastFrameAt = 0
  private cameraWaitMs = 0

  /** Whether the visual is hidden behind it: what shows meanwhile does not matter, so nothing needs to wait or fade. */
  isCovering = (): boolean => this.isCovered

  /** `source` is what the look finds people in, and `clips` the clips when it is those. */
  start = (source: PeopleSourceKind, clips: readonly string[] = []): void => {
    if (this.root) return
    this.letters = [...TITLE].map(createLetter)
    const eye = element('loader__eye', element('loader__solid', ...Array.from({ length: SLICES }, (_, index) => createSlice(index))))
    this.root = element('loader', element('loader__title', ...this.letters), eye, this.status)
    this.root.setAttribute('role', 'progressbar')
    this.root.setAttribute('aria-label', 'Loading Fractaleyez')
    this.isCovered = true
    this.lastFrameAt = performance.now()
    this.draw(this.lastFrameAt)
    document.body.appendChild(this.root)
    this.hold = peopleRegions.hold(source, clips)
    void this.hold.ready
      .then(() => Promise.race([startupTimeline.reached('meaningful'), wait(LAYERS_WAIT_MS)]))
      .then(() => {
        this.isDone = true
      })
  }

  /** Fades it out, whether or not it got to the end. */
  dismiss = (): void => {
    const { root } = this
    if (!root || !this.isCovered) return
    this.isCovered = false
    window.cancelAnimationFrame(this.frame)
    root.classList.add('loader--leaving')
    this.hold?.release()
    window.setTimeout(() => root.remove(), FADE_MS)
  }

  private draw = (now: number): void => {
    this.frame = window.requestAnimationFrame(this.draw)
    const state = peopleRegions.getState()
    const deltaMs = now - this.lastFrameAt
    const progress = this.progress.step({ ...state, isDone: this.isDone }, deltaMs)
    this.cameraWaitMs = cameraSource.getState().status === 'starting' ? this.cameraWaitMs + deltaMs : 0
    this.lastFrameAt = now
    this.drawTitle(progress)
    this.setStatus(this.describe(state.phase === 'downloading' ? state.percent : null))
    this.root?.setAttribute('aria-valuenow', String(Math.round(progress * 100)))
    if (progress < 1) return
    window.cancelAnimationFrame(this.frame)
    window.setTimeout(this.dismiss, REST_MS)
  }

  private drawTitle = (progress: number): void => {
    // Without motion the title only gets brighter.
    const isStill = prefersReducedMotion()
    this.letters.forEach((letter, index) => {
      const { offsetEm, scale, blurPx, opacity } = letterLook(progress, index, this.letters.length)
      letter.style.opacity = String(opacity)
      if (isStill) return
      letter.style.transform = `translateX(${offsetEm}em) scale(${scale})`
      letter.style.filter = blurPx > 0.05 ? `blur(${blurPx}px)` : 'none'
    })
  }

  private describe = (percent: number | null): string => {
    if (this.isDone) return ''
    if (percent !== null) return `Loading ${percent}%`
    return this.cameraWaitMs > CAMERA_PROMPT_MS ? 'Allow your camera to start' : 'Starting'
  }

  private setStatus = (text: string): void => {
    if (this.status.textContent !== text) this.status.textContent = text
  }
}

export const bootLoader = new BootLoader()
