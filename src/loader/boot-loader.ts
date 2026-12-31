import './loader.css'

import { cameraSource } from '../visualization/camera-source'
import { startupTimeline } from '../visualization/perf/startup'
import { peopleRegions, type PeopleSourceKind, type RegionsHold, type RegionsState } from '../visualization/person-mask'
import { Landing, type LandingActions, type LandingChoice } from './landing'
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
/** With the regions ready (or none to wait for), how long to wait for a layer that is slow to load before showing the visual without it. */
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

const createLine = (className: string, text: string): HTMLParagraphElement => {
  const node = document.createElement('p')
  node.className = className
  node.textContent = text
  return node
}

const createChoice = (className: string, text: string, onClick: () => void): HTMLButtonElement => {
  const node = document.createElement('button')
  node.type = 'button'
  node.className = `loader__choice ${className}`
  node.textContent = text
  node.addEventListener('click', onClick)
  return node
}

/** What replaces the status line on the landing. loader.css shows the lines that go with the screen's size. */
const createLandingContent = (choose: (choice: LandingChoice) => void): HTMLDivElement => element(
  'loader__landing',
  createLine('loader__tagline', 'A visualizer that listens. Fractals, particles and video, all moving to the music around you.'),
  element(
    'loader__choices',
    createChoice('loader__choice--main', 'Show me the way', () => choose('tour')),
    createChoice('loader__choice--other', 'Explore the visualizer', () => choose('explore')),
  ),
  createLine('loader__note loader__note--tour', '2 minute tour. You\'ll leave with a visual of your own.'),
  createLine('loader__note loader__note--music', 'Play some music nearby. We\'ll ask for your mic next.'),
  createLine('loader__note loader__note--phone', 'Best with sound on and music playing nearby'),
)

// The app under the landing takes no keys. Its handlers are all on the document, so stopping here covers every one; Tab, Enter and Space
// still work, being the browser's own.
const holdKey = (event: KeyboardEvent): void => event.stopPropagation()

const setAppInert = (isInert: boolean): void => {
  document.getElementById('root')?.toggleAttribute('inert', isInert)
}

export type BootLoaderOptions = {
  /** What the look finds people in; left out when there is nobody to wait for. */
  source?: PeopleSourceKind
  /** The clips, when the people are in those. */
  clips?: readonly string[]
  /** Stays as the landing once loading is over, until a choice is made. */
  landing?: LandingActions
}

const prefersReducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The loading screen for a page opened on a preset with a people region: its picture is wrong until the people model runs, so the title and
 * the spinning eye cover it until then, and it fades in finished. It also gives way when the regions cannot run (PeopleRegions.hold), so
 * nobody is left looking at it.
 *
 * With `landing` it is the landing of a first visit: once loading is over the status line gives way to two choices (landing.ts), and it
 * stays until one is made. The app underneath is inert and gets no keys meanwhile.
 */
export class BootLoader {
  private root: HTMLDivElement | null = null
  // Made in start: importing this file must not need a document (tests run in node).
  private status!: HTMLDivElement
  private letters: HTMLSpanElement[] = []
  private hold: RegionsHold | null = null
  private landing: Landing | null = null
  private readonly landingListeners = new Set<() => void>()
  private readonly progress = new LoaderProgress()
  private isDone = false
  private isCovered = false
  private frame = 0
  private lastFrameAt = 0
  private cameraWaitMs = 0

  /** Whether the visual is hidden behind it: what shows meanwhile does not matter, so nothing needs to wait or fade. */
  isCovering = (): boolean => this.isCovered

  /** Whether the landing is up, its loading included. */
  isLanding = (): boolean => this.landing !== null && this.landing.getPhase() !== 'leaving'

  /** Runs `listener` when the landing goes away, or now when there is none. Returns the unsubscribe. */
  afterLanding = (listener: () => void): (() => void) => {
    if (!this.isLanding()) {
      listener()
      return () => undefined
    }
    this.landingListeners.add(listener)
    return () => this.landingListeners.delete(listener)
  }

  start = ({ source, clips = [], landing }: BootLoaderOptions): void => {
    if (this.root) return
    this.status = element('loader__status')
    this.letters = [...TITLE].map(createLetter)
    const eye = element('loader__eye', element('loader__solid', ...Array.from({ length: SLICES }, (_, index) => createSlice(index))))
    this.root = element(landing ? 'loader loader--first' : 'loader', element('loader__title', ...this.letters), eye, landing ? this.createLanding(landing) : this.status)
    this.root.setAttribute('role', 'progressbar')
    this.root.setAttribute('aria-label', 'Loading Fractaleyez')
    this.isCovered = true
    this.lastFrameAt = performance.now()
    this.draw(this.lastFrameAt)
    document.body.appendChild(this.root)
    this.hold = source ? peopleRegions.hold(source, clips) : null
    void (this.hold?.ready ?? Promise.resolve())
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
    this.endLanding()
    window.setTimeout(() => root.remove(), FADE_MS)
  }

  private draw = (now: number): void => {
    this.frame = window.requestAnimationFrame(this.draw)
    // Without people to wait for, a model downloading in the background is not this screen's progress.
    const state: Pick<RegionsState, 'phase' | 'percent'> = this.hold || !this.landing ? peopleRegions.getState() : { phase: 'starting', percent: 0 }
    const deltaMs = now - this.lastFrameAt
    const progress = this.progress.step({ ...state, isDone: this.isDone }, deltaMs)
    this.cameraWaitMs = cameraSource.getState().status === 'starting' ? this.cameraWaitMs + deltaMs : 0
    this.lastFrameAt = now
    this.drawTitle(progress)
    this.setStatus(this.describe(state.phase === 'downloading' ? state.percent : null))
    this.root?.setAttribute('aria-valuenow', String(Math.round(progress * 100)))
    if (progress < 1) return
    window.cancelAnimationFrame(this.frame)
    if (this.landing) this.showLanding(this.landing)
    else window.setTimeout(this.dismiss, REST_MS)
  }

  private createLanding = (actions: LandingActions): HTMLDivElement => {
    const landing = new Landing(actions, this.dismiss)
    this.landing = landing
    setAppInert(true)
    window.addEventListener('keydown', holdKey, true)
    // The choices take their room from the start, unseen, so the title and eye do not move when they show.
    return element('loader__foot', this.status, createLandingContent(landing.choose))
  }

  private showLanding = (landing: Landing): void => {
    landing.loaded()
    const { root } = this
    if (!root) return
    // A progressbar hides what is inside it from assistive tech, the buttons too.
    root.removeAttribute('aria-valuenow')
    root.setAttribute('role', 'main')
    root.setAttribute('aria-label', 'Fractaleyez')
    root.classList.add('loader--landing')
  }

  private endLanding = (): void => {
    if (!this.landing) return
    this.landing.leave()
    this.root?.toggleAttribute('inert', true)
    setAppInert(false)
    window.removeEventListener('keydown', holdKey, true)
    this.landingListeners.forEach((listener) => listener())
    this.landingListeners.clear()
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
