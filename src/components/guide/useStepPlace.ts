import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import type { AppConfig } from '../../config/configDefaults'
import { isFeatureEnabled } from '../../config/featureFlags'
import { isTypeOn } from '../../config/layerStack'
import type { TourSnapshot } from '../../tour'
import { hintOf, placeOf, trailOf } from '../../tour/tourPlaces'
import type { StepPlace, TourShell } from '../../tour/tourSteps'
import type { TourTarget } from '../../tour/tourTargets'
import { useMobileShell } from '../../utils/useMobileShell'
import { useConfigSelector } from '../config/context/useConfigSelector'
import { showSubTab } from '../config/subTabBus'
import { openMenu } from '../mobile/menuBus'
import { openSidebar } from '../sidebar/sidebarBus'
import { findTarget, targetElements } from './pageRects'
import type { Rect } from './placement'
import { usePageMoves } from './usePageMoves'

/** How long a pick is left to be seen before the step points at its next place. */
const MOVE_ON_MS = 1200
/** While the menu opens only the step's own control counts, not the way back to it. */
const OPENING_MS = 1200
/** After the sidebar's own scroll to the section. */
const REVEAL_AFTER_MS = 700
/** The sidebar's controls load the first time it opens. */
const REVEAL_WITHIN_MS = 5000
/** Catches what moves without any event, such as a section folding. */
const REMEASURE_MS = 250

export type StepSpot = { target: TourTarget; rect: Rect }
type StepPlaceView = { spot: StepSpot | null; hint: string | undefined }

/** The place, a moment after it changed within a step. */
const useSettledPlace = (place: StepPlace | null, stepKey: string): StepPlace | null => {
  const [settled, setSettled] = useState({ place, stepKey })
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled({ place, stepKey }), MOVE_ON_MS)
    return () => window.clearTimeout(timer)
  }, [place, stepKey])
  return settled.stepKey === stepKey ? settled.place : place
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
export const useStepPlace = ({ status, step, run, picks }: TourSnapshot): StepPlaceView => {
  const shell: TourShell = useMobileShell() ? 'sheet' : 'sidebar'
  const { layer } = step
  const isActive = status === 'active' && layer !== undefined
  const isLayerOn = useConfigSelector((config: AppConfig) => layer !== undefined && isTypeOn(config.layers, layer))
  const stepKey = `${run}-${step.id}-${shell}-${status}`
  const nextPlace = useMemo(() => placeOf(step, picks, isFeatureEnabled), [step, picks])
  const place = useSettledPlace(nextPlace, stepKey)

  const [isOpening, setIsOpening] = useState(true)
  useEffect(() => {
    if (!isActive) return undefined
    if (shell === 'sheet') openMenu(layer)
    else openSidebar(layer)
    setIsOpening(true)
    const timer = window.setTimeout(() => setIsOpening(false), OPENING_MS)
    return () => window.clearTimeout(timer)
  }, [isActive, stepKey, shell, layer])

  // After the menu opened on its page. Within a step only the sub-tab moves, so a menu the visitor closed stays closed.
  useEffect(() => {
    if (!isActive || !place) return undefined
    const subTab = place.subTabs?.[shell]
    if (subTab) showSubTab(layer, subTab)
    return revealTarget(place.target)
  }, [isActive, stepKey, place, shell, layer])

  const [spot, setSpot] = useState<StepSpot | null>(null)
  const measure = (): void => {
    const trail = isActive && place ? trailOf({ layer, place, shell, isLayerOn }) : []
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
  useLayoutEffect(() => measureRef.current(), [isActive, place, shell, isLayerOn, isOpening])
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

  return { spot, hint: isActive ? hintOf({ step, shell, isLayerOn, found: target }) : undefined }
}
