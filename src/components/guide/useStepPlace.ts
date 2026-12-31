import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import type { AppConfig } from '../../config/configDefaults'
import { isFeatureEnabled } from '../../config/featureFlags'
import { hasType, isTypeOn } from '../../config/layerStack'
import type { TourSnapshot } from '../../tour'
import { frontLayerOf, hintOf, menuHintOf, placeOf, trailOf } from '../../tour/tourPlaces'
import type { MenuPage, StepMenu, StepPlace, TourShell } from '../../tour/tourSteps'
import type { TourTarget } from '../../tour/tourTargets'
import { useMobileShell } from '../../utils/useMobileShell'
import { useConfigSelector } from '../config/context/useConfigSelector'
import { showSubTab } from '../config/subTabBus'
import { closeMenu, openMenu } from '../mobile/menuBus'
import { openSidebar } from '../sidebar/sidebarBus'
import { findTarget, targetElements } from './pageRects'
import type { Rect } from './placement'
import { usePageMoves } from './usePageMoves'

/** How long a pick is left to be seen before the step points at its next place. */
const MOVE_ON_MS = 1200
/** How long an effect's description is left to be read on a phone, before anything moves on. */
export const READ_EFFECT_MS = 4000
/** While the menu opens only the step's own control counts, not the way back to it. */
const OPENING_MS = 1200
/** After the sidebar's own scroll to the section. */
const REVEAL_AFTER_MS = 700
/** The sidebar's controls load the first time it opens. */
const REVEAL_WITHIN_MS = 5000
/** Catches what moves without any event, such as a section folding. */
const REMEASURE_MS = 250

export type StepSpot = { target: TourTarget; rect: Rect }
type StepPlaceView = {
  spot: StepSpot | null
  hint: string | undefined
  /** What the eye says at this place, in place of the step's line. */
  line: string | undefined
}

/** A layer step has a place, another step in the menu has a menu. */
type Where = { place: StepPlace | null; menu: StepMenu | null }

type SettleInput = {
  where: Where
  /** A new one is followed at once. */
  key: string
  delayMs: number
  /** Starts the wait over. */
  activity: unknown
  /** Stays where it is: the step is over. */
  isFrozen: boolean
}

/** Where the step is, a moment after that changed within it. */
const useSettled = ({ where, key, delayMs, activity, isFrozen }: SettleInput): Where => {
  const [settled, setSettled] = useState({ where, key })
  const isNew = settled.key !== key
  useEffect(() => {
    if (isNew) {
      setSettled({ where, key })
      return undefined
    }
    if (isFrozen) return undefined
    const timer = window.setTimeout(() => setSettled({ where, key }), delayMs)
    return () => window.clearTimeout(timer)
  }, [where, key, isNew, delayMs, activity, isFrozen])
  return isNew ? where : settled.where
}

/** Scrolls the control into view, once it is there and its menu is open. */
const revealTarget = (target: TourTarget): (() => void) => {
  const until = performance.now() + REVEAL_WITHIN_MS
  let timer = 0
  const reveal = (): void => {
    const element = targetElements(target).find((each) => {
      const { right, width, height } = each.getBoundingClientRect()
      return right > 0 && width > 0 && height > 0
    })
    if (element) element.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    else if (performance.now() < until) timer = window.setTimeout(reveal, REMEASURE_MS)
  }
  timer = window.setTimeout(reveal, REVEAL_AFTER_MS)
  return () => window.clearTimeout(timer)
}

/** Opens the menu where the step's task is, and says what to outline: the control, or the way back to it. */
export const useStepPlace = ({ status, step, beat, run, picks, hasTriedEffects, lastEffect, isStepDone }: TourSnapshot): StepPlaceView => {
  const shell: TourShell = useMobileShell() ? 'sheet' : 'sidebar'
  const { layer } = step
  const isActive = status === 'active' && (layer !== undefined || step.menu !== undefined)
  const isLayerOn = useConfigSelector((config: AppConfig) => layer !== undefined && isTypeOn(config.layers, layer))
  const isInStack = useConfigSelector((config: AppConfig) => layer !== undefined && hasType(config.layers, layer))
  const stepKey = `${run}-${step.id}-${shell}-${status}`
  const nextPlace = useMemo(() => placeOf(step, picks, isFeatureEnabled), [step, picks])
  // The front layer is read once per beat, so turning it off doesn't open another one's page.
  const nextMenu = useMemo(
    () => step.menu?.({ shell, beat, hasTriedEffects, frontLayer: frontLayerOf(window.config.layers) }) ?? null,
    [step, shell, beat, hasTriedEffects, run],
  )
  const where = useMemo<Where>(() => ({ place: nextPlace, menu: nextMenu }), [nextPlace, nextMenu])
  const { place, menu } = useSettled({
    where,
    key: `${stepKey}-${beat}`,
    delayMs: shell === 'sheet' && lastEffect ? READ_EFFECT_MS : MOVE_ON_MS,
    activity: lastEffect,
    isFrozen: isStepDone,
  })
  const page: MenuPage | null = layer ?? menu?.page ?? null
  const goal = place?.target ?? menu?.target ?? null

  const closesSheet = status === 'active' && step.closesSheet === true && shell === 'sheet'
  useEffect(() => {
    if (closesSheet) closeMenu()
  }, [closesSheet, run])

  const [isOpening, setIsOpening] = useState(true)
  useEffect(() => {
    if (!isActive) return undefined
    if (!page) {
      setIsOpening(false)
      return undefined
    }
    if (shell === 'sheet') openMenu(page)
    else openSidebar(page)
    setIsOpening(true)
    const timer = window.setTimeout(() => setIsOpening(false), OPENING_MS)
    return () => window.clearTimeout(timer)
  }, [isActive, stepKey, shell, page])

  // After the menu opened on its page. Within a layer's step only the sub-tab moves, so a menu the visitor closed stays closed.
  useEffect(() => {
    if (!isActive || !goal) return undefined
    const subTab = place?.subTabs?.[shell]
    if (layer && subTab) showSubTab(layer, subTab)
    // Without the layer in the stack its control isn't there yet, only the list to add it from.
    return revealTarget(layer && !isInStack ? 'layers' : goal)
  }, [isActive, stepKey, place, goal, shell, layer, isLayerOn, isInStack])

  const [spot, setSpot] = useState<StepSpot | null>(null)
  const readTrail = (): TourTarget[] => {
    if (layer && place) return trailOf({ layer, place, shell, isLayerOn, isInStack })
    return menu ? [menu.target, ...menu.wayBack] : []
  }
  const measure = (): void => {
    const trail = isActive ? readTrail() : []
    const viewport: Rect = { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
    const names = isOpening ? trail.slice(0, 1) : trail
    const next = names.reduce<StepSpot | null>((found, name) => {
      if (found) return found
      const seen = findTarget(name, viewport)
      return seen && { target: name, rect: seen.rect }
    }, null)
    setSpot((last) => (JSON.stringify(last) === JSON.stringify(next) ? last : next))
  }
  const measureRef = useRef(measure)
  useLayoutEffect(() => {
    measureRef.current = measure
  })
  useLayoutEffect(() => measureRef.current(), [isActive, place, menu, shell, isLayerOn, isInStack, isOpening])
  usePageMoves(measureRef, isActive)
  useEffect(() => {
    if (!isActive) return undefined
    const timer = window.setInterval(() => measureRef.current(), REMEASURE_MS)
    return () => window.clearInterval(timer)
  }, [isActive])

  // For what is only drawn at times (Sidebar.css shows the Menu tab).
  const target = spot?.target ?? null
  useEffect(() => {
    if (!target) return undefined
    document.documentElement.dataset.tourSpot = target
    return () => {
      delete document.documentElement.dataset.tourSpot
    }
  }, [target])

  const readHint = (): string | undefined => {
    if (status !== 'active') return undefined
    const own = (shell === 'sheet' ? step.onPhone?.hint : undefined) ?? step.hint
    if (layer) return hintOf({ step, shell, isLayerOn, isInStack, found: target })
    return menu ? menuHintOf(menu, own, target) : own
  }
  return { spot, hint: readHint(), line: isActive ? menu?.line : undefined }
}
