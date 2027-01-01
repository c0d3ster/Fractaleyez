import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import type { AppConfig } from '../../config/configDefaults'
import { hasType, isTypeOn } from '../../config/layerStack'
import type { TourSnapshot } from '../../tour'
import { stepAdvance } from '../../tour/stepAdvance'
import { frontLayerOf, hintOf, menuHintOf, menuTrailOf, offLineOf, partOf, textOf, trailOf } from '../../tour/tourPlaces'
import type { MenuPage, StepMenu, TourShell, TourStep } from '../../tour/tourSteps'
import type { TourTarget } from '../../tour/tourTargets'
import { useMobileShell } from '../../utils/useMobileShell'
import { useConfigSelector } from '../config/context/useConfigSelector'
import { showSubTab } from '../config/subTabBus'
import { closeMenu, openMenu } from '../mobile/menuBus'
import { openSidebar, unfoldSection } from '../sidebar/sidebarBus'
import { besideMenu, findTarget, type FoundTarget, isMenuSliding, missingScroll, reveal } from './pageRects'
import type { Rect } from './placement'
import { usePageMoves } from './usePageMoves'

/** How long the visitor has to have let go before the step moves on within itself, or the menu scrolls for it. */
export const QUIET_MS = 2000
/** While the menu opens, or closes for a part on the dock, only the step's own control counts, not the way back to it. */
const OPENING_MS = 1200
/** How long nothing may have scrolled, slid or turned up for the eye to go somewhere. */
const STILL_MS = 160
/** The longest a scroll to a control takes. */
const SCROLL_MS = 1500
/** How long a control has to be scrolled out of view for the bubble to say so. */
const AWAY_MS = 600
/** How long there may be nothing to point at before the eye gives up its place. */
const LOST_MS = 600
/** Catches what moves without any event, such as a section folding. */
const REMEASURE_MS = 250

export type StepSpot = {
  target: TourTarget
  /** Null while it is scrolled out of view, or sliding in with its menu. */
  rect: Rect | null
  away: FoundTarget['away']
}

/** What the eye needs to know of a step to find its place, also of one that isn't the tour's own (closing.ts). */
export type PlacedStep = Pick<TourSnapshot, 'status' | 'beat' | 'run'> & { step: Pick<TourStep, 'layer' | 'parts' | 'menu' | 'closesSheet'> & { id: string } }

type Anchor = { target: TourTarget; rect: Rect }

type StepPlaceView = {
  /** What to outline: the control, or the way back to it. */
  spot: StepSpot | null
  /** What the eye goes beside. It stays the same while the menu scrolls or slides. */
  beside: Rect | null
  line: string
  hint: string | undefined
  note: string | undefined
}

const AWAY_NOTE = { up: 'This is further up.', down: 'This is further down.' } as const

const findSpot = (names: readonly TourTarget[], viewport: Rect): (FoundTarget & { target: TourTarget }) | null => {
  for (const target of names) {
    const found = findTarget(target, viewport)
    if (found) return { ...found, target }
  }
  return null
}

/**
 * Opens the menu where the step is, and says what to outline, what the eye goes beside and what it says. Only the start of a step, or a Next
 * within it, folds anything. When the step asks for its next part the menu goes to the tab that part is under, and scrolls to it.
 */
export const useStepPlace = (snapshot: PlacedStep): StepPlaceView => {
  const { status, step, beat, run } = snapshot
  const isPhone = useMobileShell()
  const shell: TourShell = isPhone ? 'sheet' : 'sidebar'
  const { layer } = step
  const part = partOf(snapshot)
  const isLayerOn = useConfigSelector((config: AppConfig) => layer !== undefined && isTypeOn(config.layers, layer))
  const isInStack = useConfigSelector((config: AppConfig) => layer !== undefined && hasType(config.layers, layer))
  const isLogoOn = useConfigSelector((config: AppConfig) => isTypeOn(config.layers, 'logo'))
  // The front layer is read once per part, so turning it off doesn't open another one's page.
  const readMenu = (at: number): StepMenu | null => step.menu?.({ shell, beat: at, frontLayer: frontLayerOf(window.config.layers) }) ?? null
  const menu = useMemo(() => readMenu(beat), [step, shell, beat, run])
  const isActive = status === 'active' && (layer !== undefined || menu !== null)
  const stepKey = `${run}-${step.id}-${shell}-${status}`
  const partKey = `${stepKey}-${beat}`
  /** A part that comes by itself, after the one before it was done. */
  const isFollowUp = beat > 0 && part.isOver !== undefined
  const page: MenuPage | null = layer ?? menu?.page ?? null
  const firstSubTab = step.parts[0].subTabs?.[shell]

  // A part comes with Next or once the visitor has let go, so this never closes the sheet under them.
  const closesSheet = status === 'active' && shell === 'sheet' && (step.closesSheet === true || menu?.closesSheet === true)
  useEffect(() => {
    if (closesSheet) closeMenu()
  }, [closesSheet, partKey])

  // A part on the dock has no page: the sheet closing over it takes as long as one opening.
  const openKey = isActive && (page || closesSheet) ? `${stepKey}-${page ?? 'dock'}` : null
  const [openedKey, setOpenedKey] = useState<string | null>(null)
  const isOpening = openKey !== null && openKey !== openedKey
  useEffect(() => {
    if (!openKey) return undefined
    if (page) {
      if (shell === 'sheet') openMenu(page)
      else if (isFollowUp && page !== 'layers' && page !== 'presets') unfoldSection(page)
      else openSidebar(page)
      if (layer && firstSubTab) showSubTab(layer, firstSubTab)
    }
    const timer = window.setTimeout(() => setOpenedKey(openKey), OPENING_MS)
    return () => window.clearTimeout(timer)
  }, [openKey])

  // Parts only change with Next or once the visitor has let go, so this never pulls a tab away from under them.
  const subTab = part.subTabs?.[shell]
  useEffect(() => {
    if (isActive && layer && subTab && beat > 0) showSubTab(layer, subTab)
  }, [isActive, partKey])

  const readTrail = (): TourTarget[] => {
    if (!isActive) return []
    if (layer) return trailOf({ layer, part, shell, isLayerOn, isInStack })
    return menu ? menuTrailOf(menu) : []
  }

  const goal = (layer ? part.target : menu?.target) ?? null
  /** The menu scrolls once for each part, and once more for its control when the visitor has opened what that is in. Where they go themselves is up to them. */
  const isToReveal = (name: TourTarget): boolean => revealed.current.partKey !== partKey || (name === goal && !revealed.current.hasGoal)

  const [spot, setSpot] = useState<StepSpot | null>(null)
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  /** When something last scrolled or slid. */
  const movedAt = useRef(-Infinity)
  /** The target found last, and since when. Null with nothing found. */
  const seen = useRef<{ target: TourTarget | null; since: number }>({ target: null, since: -Infinity })
  /** The part the menu was scrolled for last, and whether it was for its own control or only for the way there. */
  const revealed = useRef<{ partKey: string | null; hasGoal: boolean }>({ partKey: null, hasGoal: false })
  /** Until when the menu may be on its way to the control. It can take a slow page a while to start. */
  const scrollsUntil = useRef(-Infinity)
  /** The window changed size, so the anchor is where the control was. */
  const isAnchorStale = useRef(false)
  const again = useRef(0)

  const measure = (): void => {
    const now = performance.now()
    if (!isActive) {
      setSpot(null)
      setAnchor(null)
      return
    }
    if (isMenuSliding()) {
      movedAt.current = now
      setSpot((last) => (last?.rect ? { ...last, rect: null, away: null } : last))
      return
    }
    const trail = readTrail()
    const viewport: Rect = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
    const found = findSpot(isOpening ? trail.slice(0, 1) : trail, viewport)
    if ((found?.target ?? null) !== seen.current.target) seen.current = { target: found?.target ?? null, since: now }
    const { since } = seen.current
    const stillMs = now - Math.max(movedAt.current, since)
    // For a new part the menu may not have begun to move yet: `show` below says when it is done.
    const isNewPart = revealed.current.partKey !== partKey
    setSpot((last) => {
      const isKnown = stillMs >= AWAY_MS && !isNewPart && now >= scrollsUntil.current
      const isSaid = isKnown || (last?.target === found?.target && last?.away === found?.away)
      const next = found && { target: found.target, rect: found.away ? null : found.rect, away: isSaid ? found.away : null }
      return JSON.stringify(last) === JSON.stringify(next) ? last : next
    })
    if (!found) {
      if (!isOpening && now - since > LOST_MS) setAnchor(null)
      return
    }
    if (anchor?.target === found.target && !isAnchorStale.current) return
    if (stillMs < STILL_MS) {
      window.clearTimeout(again.current)
      again.current = window.setTimeout(() => measureRef.current(), STILL_MS)
      return
    }
    if (isNewPart) return
    const isInPlace = found.away === null && missingScroll(found.element) === 0
    if (!isInPlace && (isToReveal(found.target) || now < scrollsUntil.current)) return
    isAnchorStale.current = false
    setAnchor({ target: found.target, rect: besideMenu(found) })
  }
  const measureRef = useRef(measure)
  useLayoutEffect(() => {
    measureRef.current = measure
  })
  // As if something had just moved: what opens the menu scrolls it only a frame or two from now.
  useLayoutEffect(() => {
    movedAt.current = performance.now()
  }, [openKey])
  useLayoutEffect(() => measureRef.current(), [isActive, part, menu, shell, isLayerOn, isInStack, isOpening])
  usePageMoves(measureRef, isActive)
  useEffect(() => {
    if (!isActive) return undefined
    const onScroll = (): void => {
      movedAt.current = performance.now()
    }
    const onResize = (): void => {
      isAnchorStale.current = true
    }
    const passive = { capture: true, passive: true }
    document.addEventListener('scroll', onScroll, passive)
    window.addEventListener('resize', onResize)
    const timer = window.setInterval(() => measureRef.current(), REMEASURE_MS)
    return () => {
      document.removeEventListener('scroll', onScroll, passive)
      window.removeEventListener('resize', onResize)
      window.clearInterval(timer)
      window.clearTimeout(again.current)
    }
  }, [isActive])

  // At once for a new part, which only comes with Next or after the visitor has let go. For a control they have just come to, only after that
  // long again.
  const target = spot?.target ?? null
  useEffect(() => {
    if (!isActive || !target || !isToReveal(target)) return undefined
    let timer = 0
    let request = 0
    const show = (): void => {
      const now = performance.now()
      if (now - movedAt.current < STILL_MS || isMenuSliding()) {
        timer = window.setTimeout(waitForFrames, STILL_MS)
        return
      }
      revealed.current = { partKey, hasGoal: target === goal }
      const found = findSpot([target], { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight })
      if (found && missingScroll(found.element) !== 0) {
        scrollsUntil.current = now + SCROLL_MS
        reveal(found.element)
      }
      measureRef.current()
    }
    // A scroll that was asked for shows a frame or two later, however long those take.
    const waitForFrames = (): void => {
      request = requestAnimationFrame(() => {
        request = requestAnimationFrame(show)
      })
    }
    const isNewPart = revealed.current.partKey !== partKey
    const stopWaiting = isNewPart ? undefined : stepAdvance.whenQuiet(QUIET_MS, waitForFrames)
    if (isNewPart) timer = window.setTimeout(waitForFrames, STILL_MS)
    return () => {
      stopWaiting?.()
      window.clearTimeout(timer)
      cancelAnimationFrame(request)
    }
  }, [isActive, partKey, target])

  // For what is only drawn at times (Sidebar.css shows the Menu tab).
  useEffect(() => {
    if (!target) return undefined
    document.documentElement.dataset.tourSpot = target
    return () => {
      delete document.documentElement.dataset.tourSpot
    }
  }, [target])

  const { line, hint: ownHint } = textOf({ part, isPhone, isLogoOn })
  const readHint = (): string | undefined => {
    if (layer) return hintOf({ layer, part, hint: ownHint, shell, isLayerOn, isInStack, found: target })
    return menu ? menuHintOf(menu, ownHint, target) : ownHint
  }
  const menuNote = menu && target === menu.target ? menu.note : undefined
  return { spot, beside: anchor?.rect ?? null, line: layer && !isLayerOn ? offLineOf(layer) : line, hint: readHint(), note: spot?.away ? AWAY_NOTE[spot.away] : menuNote }
}
