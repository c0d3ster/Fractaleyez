import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import './info.css'
import type { LayerType } from '../../../config/configDefaults'
import { LAYER_CATEGORY_COLORS, LAYER_REGISTRY } from '../../../config/layers'
import { LayerIcon } from '../LayerIcon'
import { enterInfo, hideInfo, IDLE_INFO, InfoState, updateInfo } from './infoState'

// What a hovered or focused control says about itself shows in one strip at the bottom of the expanded config, always in the
// same place, instead of in the browser's own tooltip (slow, unstyled, in a different place each time and clipped by the window).
// The text and the actions that set it are in separate contexts: a control only needs the actions, which never change, so
// hovering re-renders the strip and nothing else (the pop-out shares its thread with the visualizer).

type InfoActions = {
  /** A pointer or focus arrived on a control: a new hover, which the strip fades to. */
  enter: (text: string, layers?: readonly LayerType[]) => void
  /** The pointer moved over the control it is already on: the text may have changed, and is swapped in place. */
  update: (text: string, layers?: readonly LayerType[]) => void
  hide: () => void
}

const InfoTextContext = createContext<InfoState>(IDLE_INFO)
const InfoActionsContext = createContext<InfoActions | null>(null)

/** What an element needs to describe itself. Spread it onto the element: `<button {...info('Saves the preset')} />`. */
export type InfoProps = Pick<React.HTMLAttributes<HTMLElement>, 'title' | 'onPointerEnter' | 'onPointerMove' | 'onPointerLeave' | 'onFocus' | 'onBlur'>

type InfoProviderProps = { children: React.ReactNode }

export const InfoProvider = ({ children }: InfoProviderProps): React.ReactElement => {
  const [state, setState] = useState<InfoState>(IDLE_INFO)
  const actions = useMemo<InfoActions>(() => ({
    enter: (text, layers) => setState((previous) => enterInfo(previous, text, layers)),
    update: (text, layers) => setState((previous) => updateInfo(previous, text, layers)),
    hide: () => setState(hideInfo),
  }), [])
  return (
    <InfoActionsContext.Provider value={actions}>
      <InfoTextContext.Provider value={state}>{children}</InfoTextContext.Provider>
    </InfoActionsContext.Provider>
  )
}

/**
 * Returns a function that turns a description into the props for the element it describes. Where there is no strip (the
 * sidebar in the main window) the description is the element's own `title`, so it still shows. No text means no props.
 * `layers` adds their icons before the text in the strip (a preset's or pack's layers); a `title` has the text alone.
 */
export const useInfo = (): ((text: string | undefined, layers?: readonly LayerType[]) => InfoProps) => {
  const actions = useContext(InfoActionsContext)
  return useCallback((text, layers) => {
    if (!text) return {}
    if (!actions) return { title: text }
    // Moving over the element updates the text in place, so a description that changes while it is hovered (the live numbers in the Performance panel) keeps up.
    return {
      onPointerEnter: () => actions.enter(text, layers),
      onPointerMove: () => actions.update(text, layers),
      onPointerLeave: actions.hide,
      onFocus: () => actions.enter(text, layers),
      onBlur: actions.hide,
    }
  }, [actions])
}

/** A preset's or pack's layers as their icons, front first, in their colors. */
const InfoLayers = ({ layers }: { layers: readonly LayerType[] }): React.ReactElement => (
  <span className='info-strip__layers' aria-hidden='true'>
    {layers.map((key) => (
      <span key={key} className='info-strip__layer' style={{ color: LAYER_CATEGORY_COLORS[LAYER_REGISTRY[key].category] }}>
        <LayerIcon icon={LAYER_REGISTRY[key].icon} size={16} />
      </span>
    ))}
  </span>
)

const IDLE_TEXT = 'Hover a control to see what it does.'

// How long the text takes to fade out, and then in.
const FADE_MS = 120

const COLLAPSED_KEY = 'infoStripCollapsed'
const MODE_KEY = 'infoStripMode'

/** What the strip shows when no control outside it is hovered: the idle hint, or the performance readouts. */
type StripMode = 'info' | 'perf'

const readMode = (): StripMode => {
  try {
    return window.localStorage.getItem(MODE_KEY) === 'perf' ? 'perf' : 'info'
  } catch {
    return 'info'
  }
}

const writeMode = (mode: StripMode): void => {
  try {
    window.localStorage.setItem(MODE_KEY, mode)
  } catch {
    // Storage can be blocked; the mode still holds for this visit.
  }
}

const readCollapsed = (): boolean => {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

const writeCollapsed = (collapsed: boolean): void => {
  try {
    window.localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0')
  } catch {
    // Storage can be blocked; the strip still hides for this visit.
  }
}

/**
 * The strip itself: pinned to the bottom of the expanded config, showing what the control under the pointer (or in focus) does.
 * Moving to another control fades the text out and the new one in; the arrow at its top middle hides the strip, leaving only a
 * small arrow to bring it back, and the choice is kept.
 */
type InfoStripProps = {
  /** What Perf shows; the strip has no switch without it. */
  perf?: React.ReactNode
}

export const InfoStrip = ({ perf }: InfoStripProps): React.ReactElement => {
  const { text, session, layers } = useContext(InfoTextContext)
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [mode, setMode] = useState<StripMode>(readMode)
  // The readouts describe themselves when hovered too, which would swap them for their own text, so hovers inside the strip are left out.
  const [inside, setInside] = useState(false)
  const pickMode = (next: StripMode): void => {
    setMode(next)
    writeMode(next)
  }
  // What is on show lags the hovered text by the fade, so the old text can fade out before the new one fades in.
  const [shown, setShown] = useState<string | null>(text)
  const [shownLayers, setShownLayers] = useState(layers)
  const [visible, setVisible] = useState(true)
  const latest = useRef({ text, layers })
  latest.current = { text, layers }
  const fading = useRef(false)
  const firstSession = useRef(true)

  useEffect(() => {
    if (firstSession.current) {
      firstSession.current = false
      return undefined
    }
    fading.current = true
    setVisible(false)
    const timer = window.setTimeout(() => {
      fading.current = false
      setShown(latest.current.text)
      setShownLayers(latest.current.layers)
      setVisible(true)
    }, FADE_MS)
    return () => window.clearTimeout(timer)
  }, [session])

  useEffect(() => {
    if (fading.current) return
    setShown(text)
    setShownLayers(layers)
  }, [text, layers])

  const toggle = (): void => {
    setCollapsed((hidden) => {
      writeCollapsed(!hidden)
      return !hidden
    })
  }
  const arrow = (
    <button type='button' className='info-strip__toggle' aria-expanded={!collapsed} aria-label={collapsed ? 'Show the hint strip' : 'Hide the hint strip'} onClick={toggle}>
      <svg viewBox='0 0 12 8' width='12' height='8' aria-hidden='true' fill='none' stroke='currentColor' strokeWidth='1.6' strokeLinecap='round' strokeLinejoin='round'>
        <path d={collapsed ? 'M1 6.5 6 1.5 11 6.5' : 'M1 1.5 6 6.5 11 1.5'} />
      </svg>
    </button>
  )
  if (collapsed) return <div className='info-strip info-strip--collapsed'>{arrow}</div>
  const textClass = ['info-strip__text', shown === null ? 'info-strip__text--idle' : '', visible ? '' : 'info-strip__text--hidden'].filter(Boolean).join(' ')
  const perfShown = perf !== undefined && mode === 'perf' && (inside || shown === null)
  return (
    <div className='info-strip' role='status' onPointerEnter={() => setInside(true)} onPointerLeave={() => setInside(false)}>
      {arrow}
      {perf !== undefined && (
        <span className='info-strip__modes' role='group' aria-label='Bottom bar shows'>
          {(['info', 'perf'] as const).map((option) => (
            <button key={option} type='button' aria-pressed={mode === option} className={`info-strip__mode${mode === option ? ' info-strip__mode--on' : ''}`} onClick={() => pickMode(option)}>
              {option === 'info' ? 'Info' : 'Perf'}
            </button>
          ))}
        </span>
      )}
      <span className='info-strip__body'>
        {perfShown ? perf : (
          <span className={textClass}>
            {shown !== null && shownLayers && shownLayers.length > 0 && <InfoLayers layers={shownLayers} />}
            {shown ?? IDLE_TEXT}
          </span>
        )}
      </span>
    </div>
  )
}
