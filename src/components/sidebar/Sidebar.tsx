import React, { Suspense, lazy, useState, useEffect, useCallback, useRef } from 'react'
import classNames from 'classnames'
import './Sidebar.css'

import { PreviewLockFrame } from '../presets/PreviewLockFrame'
import { Presets, PresetSelection } from '../presets/Presets'
import { SavePreset } from '../presets/SavePreset'
import { LayerUndoBar } from '../config/LayerUndoBar'
import { watchCopyShortcut } from '../config/copyConfig'
import { useOpenCategories } from '../config/useOpenCategories'
import { readHotkey } from '../../config/hotkeys'
import { bootLoader } from '../../loader'
import { afterStartup, useAfterStartup } from '../../utils/afterStartup'
import { tourTarget } from '../../tour/tourTargets'
import { type SidebarSection, subscribeCloseSidebar, subscribeOpenSidebar, subscribeUnfoldSection } from './sidebarBus'
import { useSectionScroll } from './useSectionScroll'
import { SLIDE_OUT_MS, shouldRenderConfigBody, canParkConfigBody } from './configBodyParking'

// The config controls are a chunk of their own, loaded (and mounted, hidden) in idle time after startup, or at once when the sidebar opens
// first; the UI's first mount skips them, since the sidebar starts closed.
const loadConfigAccordion = (): Promise<{ default: typeof import('../config/ConfigAccordion').ConfigAccordion }> =>
  import(/* webpackChunkName: "config-accordion" */ '../config/ConfigAccordion').then((module) => ({ default: module.ConfigAccordion }))
const ConfigAccordion = lazy(loadConfigAccordion)
void afterStartup().then(loadConfigAccordion)

const SUB_TAB = '.layer-tabs__tab'
/** What still answers a click during a premium preview, since it only shows or hides config: each section's title and a layer's sub-tabs. */
const PEEK_SELECTOR = `[data-config-entry] > div > .category-container > .category-title, ${SUB_TAB}`

type SidebarProps = {
  setConfigWindow: () => void
  configWindowVisible: boolean
}

const SidebarInner = ({ setConfigWindow, configWindowVisible }: SidebarProps): React.ReactElement => {
  const [sidebarVisible, setSidebarVisible] = useState<boolean | null>(null)
  const [tabVisible, setTabVisible] = useState(true)
  const [prefill, setPrefill] = useState<PresetSelection | null>(null)
  const hideTimerRef = useRef<number | null>(null)
  const { openCategories, toggleOpen, openCategory, openAlongside, closeCategories } = useOpenCategories(false)
  // During a premium preview the controls are locked, but a section header still opens and closes its section so the config can be looked through.
  const peekSection = useCallback((header: HTMLElement): void => {
    if (header.matches(SUB_TAB)) {
      header.click()
      return
    }
    const entry = header.closest<HTMLElement>('[data-config-entry]')?.dataset.configEntry
    if (entry) toggleOpen(entry)
  }, [toggleOpen])
  // True once the sidebar has been out of sight, with the expanded config window open, long enough that its config body can go (see configBodyParking.ts).
  const [bodySettled, setBodySettled] = useState(false)

  const hideTabDelayed = useCallback((waitTime: number | React.MouseEvent<HTMLDivElement>) => {
    if (!hideTimerRef.current) {
      hideTimerRef.current = window.setTimeout(() => {
        setTabVisible(false)
        hideTimerRef.current = null
      }, Number.isInteger(waitTime) ? (waitTime as number) : 1000)
    }
  }, [])

  const showTab = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
    setTabVisible(true)
  }, [])

  const scrollRef = useRef<HTMLDivElement>(null)
  const scrollToSection = useSectionScroll(scrollRef)
  useEffect(() => subscribeOpenSidebar((section?: SidebarSection) => {
    setSidebarVisible(true)
    if (!section) return
    if (section === 'layers') closeCategories()
    else if (section !== 'presets') openCategory(section)
    scrollToSection(section)
  }), [openCategory, closeCategories, scrollToSection])
  useEffect(() => subscribeUnfoldSection(openAlongside), [openAlongside])
  // One that was never open stays as it is, without the slide.
  useEffect(() => subscribeCloseSidebar(() => setSidebarVisible((prev) => prev && false)), [])

  const toggleSidebar = useCallback(() => setSidebarVisible((prev) => !prev), [])

  const handleSetConfigWindow = useCallback(() => {
    if (!configWindowVisible) setSidebarVisible(false)
    setConfigWindow()
  }, [setConfigWindow, configWindowVisible])

  // Counted from when the landing goes away on a first visit, so the tab is still there when people arrive.
  useEffect(() => bootLoader.afterLanding(() => {
    showTab()
    hideTabDelayed(5000)
  }), [showTab, hideTabDelayed])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      const action = readHotkey(event, document.activeElement?.tagName)
      if (action?.type === 'configWindow') handleSetConfigWindow()
      else if (action?.type === 'sidebar') toggleSidebar()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [handleSetConfigWindow, toggleSidebar])

  useEffect(() => watchCopyShortcut(document), [])

  const parkable = canParkConfigBody(configWindowVisible, sidebarVisible)
  useEffect(() => {
    if (!parkable) {
      setBodySettled(false)
      return undefined
    }
    const timer = window.setTimeout(() => setBodySettled(true), SLIDE_OUT_MS)
    return () => window.clearTimeout(timer)
  }, [parkable])
  const startupOver = useAfterStartup()
  const showConfigBody = (startupOver || sidebarVisible !== null) && shouldRenderConfigBody(configWindowVisible, sidebarVisible, bodySettled)

  const sidebarContentClasses = classNames('sidebar-content', {
    'slide-in': sidebarVisible,
    'slide-out': sidebarVisible === false
  })
  const tabClasses = classNames('tab', {
    'tab-fade-in': tabVisible,
    'tab-fade-out': !tabVisible
  })
  const expandConfigClasses = classNames('expand-config', {
    'expanded': configWindowVisible
  })

  return (
    <div
      className='sidebar-container'
      onMouseEnter={showTab}
      onMouseLeave={hideTabDelayed}>
      <div className={sidebarContentClasses}>
        <button
          className={tabClasses}
          {...(!sidebarVisible && tourTarget('sidebar-tab'))}
          onClick={toggleSidebar}>
          Menu
        </button>
        <div ref={scrollRef} className='sidebar-scroll'>
          <div className='flow-root'>
            <div className='sidebar-title-row'>
              <h2 className='sidebar-title'>Presets</h2>
              <SavePreset prefill={prefill} onSaved={() => setPrefill(null)} />
            </div>
          </div>
          <Presets
            onSelect={setPrefill}
            onPackSelect={(pack: string) => setPrefill(prev => prev ? { ...prev, pack } : { name: '', label: '', pack, isOwn: false })}
          />
          <div className='sidebar-config-row flow-root'>
            <h2 className='sidebar-title'>Configuration</h2>
            <button
              className={expandConfigClasses}
              {...tourTarget('popout')}
              onClick={handleSetConfigWindow}>
              ⤢
            </button>
          </div>
          {showConfigBody && (
            <PreviewLockFrame peekSelector={PEEK_SELECTOR} onPeek={peekSection}>
              <Suspense fallback={null}>
                <ConfigAccordion openCategories={openCategories} toggleOpen={toggleOpen} openCategory={openCategory} progressive={sidebarVisible === null} />
              </Suspense>
            </PreviewLockFrame>
          )}
        </div>
        <LayerUndoBar />
      </div>
    </div>
  )
}

export const Sidebar = SidebarInner
