import './loader.css'

import { afterStartup } from '../utils/afterStartup'
import { cameraSource } from '../visualization/camera-source'
import { startupTimeline } from '../visualization/perf/startup'
import { peopleRegions, type PeopleSourceKind, type RegionsHold, type RegionsState } from '../visualization/person-mask'
import { HandOff } from './hand-off'
import { type EyeSpot, type HandOffLook, TILT_DEG } from './hand-off-look'
import { Landing, type LandingActions, type LandingChoice } from './landing'
import { LoaderProgress } from './progress'
import { letterKeyframes, letterLook, TITLE_MS } from './title-look'

const TITLE = 'FRACTALEYEZ'
const EYE_URL = '/fractaleye.png'
const SLICES = 26
/** The eye's thickness against its size, as the 3D logo's (DEPTH_FRACTION in logo-layer.ts). */
const DEPTH = 0.1
/** How long the finished title stays before it fades. */
const REST_MS = 200
/** As long as the fade in loader.css, with a little to spare. */
const FADE_MS = 1000
/** The eye's perspective in loader.css. */
const PERSPECTIVE_PX = 1100
/** With the regions ready (or none to wait for), how long to wait for a layer that is slow to load before showing the visual without it. */
const LAYERS_WAIT_MS = 8000
/** With the title done, how long the visual may wait for the UI to mount under the black, so its fade doesn't land on that work. */
const UI_WAIT_MS = 3000
/** A camera that takes longer than this to start is waiting for the viewer's answer. One already allowed is quicker. */
const CAMERA_PROMPT_MS = 1500

const wait = (ms: number): Promise<void> => new Promise((resolve) => {
  window.setTimeout(resolve, ms)
})

/** A frame longer than this shows as a hitch in what moves. */
const HITCH_MS = 60
const SMOOTH_MS = 500

/** Resolves once the page has drawn without a hitch for SMOOTH_MS. */
const untilSmooth = (): Promise<void> => new Promise((resolve) => {
  let last = performance.now()
  let since = last
  const check = (now: number): void => {
    if (now - last > HITCH_MS) since = now
    last = now
    if (now - since >= SMOOTH_MS) resolve()
    else window.requestAnimationFrame(check)
  }
  window.requestAnimationFrame(check)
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

/** How far the welcome's own dimming of the visual is in, 0 to 1 (TourWelcome.css); null once it is all in. */
const setWelcomeDim = (amount: number | null): void => {
  const { style } = document.documentElement
  if (amount === null) style.removeProperty('--welcome-dim')
  else style.setProperty('--welcome-dim', String(amount))
}

const setAppInert = (isInert: boolean): void => {
  document.getElementById('root')?.toggleAttribute('inert', isInert)
}

/** The app's own controls would show through the landing with the visual (loader.css). */
const setAppHidden = (isHidden: boolean): void => {
  document.documentElement.classList.toggle('landing-up', isHidden)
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
 * stays until one is made. Its black thins to a dark veil as soon as the look is complete, so the visual moves behind the choices; without
 * one (no WebGL, a slow clip) it stays black. The app underneath is hidden, inert and gets no keys meanwhile. The tour's choice turns the eye into the guide
 * (hand-off.ts), whose welcome (TourWelcome, in the UI chunk) ends the landing.
 */
export class BootLoader {
  private root: HTMLDivElement | null = null
  // Made in start: importing this file must not need a document (tests run in node).
  private status!: HTMLDivElement
  private letters: HTMLSpanElement[] = []
  private hold: RegionsHold | null = null
  private titleIn: Promise<void> = Promise.resolve()
  private landing: Landing | null = null
  private readonly landingListeners = new Set<() => void>()
  private readonly progress = new LoaderProgress()
  /** From "Show me the way" to the guide's welcome. The UI chunk mounts the guide for it. */
  readonly handOff = new HandOff({
    isStill: prefersReducedMotion,
    readAngle: () => this.readAngle(),
    readEye: () => this.readEye(),
    draw: (look) => this.drawHandOff(look),
    uncover: () => this.uncover(),
    remove: (fades) => this.remove(fades),
    giveUp: () => {
      this.dismiss()
      this.landing?.giveUp()
    },
  })
  private isDone = false
  private isCovered = false
  private isVeiled = false
  private frame = 0
  private lastFrameAt = 0
  private cameraWaitMs = 0

  /** Whether the visual is hidden behind it: what shows meanwhile does not matter, so nothing needs to wait or fade. Behind the veil it shows. */
  isCovering = (): boolean => this.isCovered && !this.isVeiled

  /** Whether the landing is up, from its loading to the answer to the guide's welcome. */
  isLanding = (): boolean => this.landing !== null && this.landing.getPhase() !== 'leaving'

  /** Resolves once the landing's title is in focus, at once without a landing. Mounting the UI during it would make it stutter. */
  whenTitleIn = (): Promise<void> => this.titleIn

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
    if (landing) {
      // Behind everything else in it, and a sheet of its own, so the hand-off can fade the whole screen from whatever it is at.
      this.root.prepend(element('loader__black'))
    }
    this.lastFrameAt = performance.now()
    this.draw(this.lastFrameAt)
    document.body.appendChild(this.root)
    const title = landing ? this.playTitle() : Promise.resolve()
    this.titleIn = title
    if (landing) {
      void Promise.all([title, startupTimeline.reached('meaningful')])
        .then(() => Promise.race([startupTimeline.reached('ui').then(afterStartup).then(untilSmooth), wait(UI_WAIT_MS)]))
        .then(this.veil)
    }
    this.hold = source ? peopleRegions.hold(source, clips) : null
    void (this.hold?.ready ?? Promise.resolve())
      .then(() => Promise.all([title, Promise.race([startupTimeline.reached('meaningful'), wait(LAYERS_WAIT_MS)])]))
      .then(() => {
        this.isDone = true
      })
  }

  /** Fades it out, whether or not it got to the end. */
  dismiss = (): void => {
    if (!this.root || !this.isCovered) return
    this.handOff.cancel()
    this.uncover()
    this.remove(true)
    this.endLanding()
  }

  /** The guide's welcome was answered: it fades out and the app is the visitor's. Returns false when there is none to answer. */
  endWelcome = (): boolean => {
    if (!this.handOff.close()) return false
    this.endLanding()
    return true
  }

  /** The landing's black thins, and the visual shows dimly through it. */
  private veil = (): void => {
    if (!this.isCovered) return
    this.isVeiled = true
    this.root?.classList.add('loader--veiled')
  }

  /** The visual shows from here on. */
  private uncover = (): void => {
    this.isCovered = false
    setAppHidden(false)
    window.cancelAnimationFrame(this.frame)
    this.hold?.release()
  }

  private remove = (fades: boolean): void => {
    const { root } = this
    setWelcomeDim(null)
    if (!root) return
    if (!fades) {
      root.remove()
      return
    }
    root.classList.add('loader--leaving')
    window.setTimeout(() => root.remove(), FADE_MS)
  }

  private startHandOff = (): void => {
    this.root?.classList.add('loader--chosen')
    this.root?.toggleAttribute('inert', true)
    this.handOff.start()
  }

  private find = (selector: string): HTMLElement | null => this.root?.querySelector<HTMLElement>(selector) ?? null

  private readAngle = (): number => {
    const spin = this.find('.loader__solid')?.getAnimations()[0]
    return (spin?.effect?.getComputedTiming().progress ?? 0) * 360
  }

  /** Where the eye's front face shows: nearer than its middle, so larger, and a little lower for its tilt. */
  private readEye = (): EyeSpot => {
    const { left, top, width = 0, height = 0 } = this.find('.loader__eye')?.getBoundingClientRect() ?? { left: 0, top: 0 }
    const depth = (width * DEPTH) / 2
    const tilt = (TILT_DEG * Math.PI) / 180
    const scale = PERSPECTIVE_PX / (PERSPECTIVE_PX - depth * Math.cos(tilt))
    return { x: left + width / 2, y: top + height / 2 - depth * Math.sin(tilt) * scale, width: width * scale }
  }

  private drawHandOff = ({ spinDeg, titleOpacity, guideOpacity, blackOpacity }: HandOffLook): void => {
    const title = this.find('.loader__title')
    const foot = this.find('.loader__foot')
    const solid = this.find('.loader__solid')
    if (title) title.style.opacity = String(titleOpacity)
    if (foot) foot.style.opacity = String(titleOpacity)
    if (solid) {
      solid.style.animation = 'none'
      solid.style.transform = `rotateX(${TILT_DEG}deg) rotateY(${spinDeg}deg)`
      solid.style.visibility = guideOpacity < 1 ? '' : 'hidden'
    }
    setWelcomeDim(1 - blackOpacity)
    if (!this.root) return
    this.root.style.transition = 'none'
    this.root.style.opacity = String(blackOpacity)
  }

  private draw = (now: number): void => {
    this.frame = window.requestAnimationFrame(this.draw)
    // Without people to wait for, a model downloading in the background is not this screen's progress.
    const state: Pick<RegionsState, 'phase' | 'percent'> = this.hold || !this.landing ? peopleRegions.getState() : { phase: 'starting', percent: 0 }
    const deltaMs = now - this.lastFrameAt
    const progress = this.progress.step({ ...state, isDone: this.isDone }, deltaMs)
    this.cameraWaitMs = cameraSource.getState().status === 'starting' ? this.cameraWaitMs + deltaMs : 0
    this.lastFrameAt = now
    // The landing's plays by itself (playTitle).
    if (!this.landing) this.drawTitle(progress)
    this.setStatus(this.describe(state.phase === 'downloading' ? state.percent : null))
    this.root?.setAttribute('aria-valuenow', String(Math.round(progress * 100)))
    if (progress < 1) return
    window.cancelAnimationFrame(this.frame)
    if (this.landing) this.showLanding(this.landing)
    else window.setTimeout(this.dismiss, REST_MS)
  }

  private createLanding = (actions: LandingActions): HTMLDivElement => {
    const landing = new Landing(actions, { dismiss: this.dismiss, handOff: this.startHandOff })
    this.landing = landing
    setAppInert(true)
    setAppHidden(true)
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

  /** Brings the landing's title into focus at its own pace. Resolves once it is there. */
  private playTitle = (): Promise<void> => {
    const isStill = prefersReducedMotion()
    this.letters.forEach((letter, index) => {
      letter.animate(letterKeyframes(index, this.letters.length, isStill), { duration: TITLE_MS, fill: 'both' })
    })
    return wait(TITLE_MS)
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
