import React, { useCallback, useEffect, useRef } from 'react'
import { useInfo } from './info/info'
import classNames from 'classnames'
import './LayerHeader.css'

import { ConfigContextValue, connectConfigActions } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { ResetIcon } from './ResetIcon'
import { LayerBlendPicker } from './LayerBlendPicker'
import { LayerIcon } from './LayerIcon'
import { HotkeyBadge } from '../common/HotkeyBadge'
import { AppConfig, BlendMode, LayerId } from '../../config/configDefaults'
import { layerMeta } from '../../config/layerStack'
import { LAYER_CATEGORY_COLORS, LAYER_REGISTRY, layerType } from '../../config/layers'
import { getParticleCrossfadeDurationMs } from '../../config/visualizer.config'
import { stepOpacity } from '../../visualization/layers/fade'

const DRAG_THRESHOLD_PX = 4
const KEY_STEP = 0.05

type LayerHeaderProps = {
  layerId: LayerId
  title: string
  setLayerEnabled: ConfigContextValue['setLayerEnabled']
  setLayerOpacity: ConfigContextValue['setLayerOpacity']
  setLayerBlendMode: ConfigContextValue['setLayerBlendMode']
  /** Sidebar only: shows a reset button that restores the layer's section to the preset (the pop-out has its own above the header). */
  onReset?: () => void
  /** Sidebar only: makes a plain click toggle the body. */
  collapsible?: boolean
  /** Sidebar only: whether the body is open, for the caret. */
  open?: boolean
  onToggleOpen?: () => void
  /** Takes the layer out of the stack: shows a × beside the reset button. */
  onRemove?: () => void
  /** What the row is dragged by to reorder it, where the rows follow the stack. It keeps its pointer events from the header's opacity drag. */
  dragHandle?: React.ReactNode
  /** Pop-out only: the opacity reads above the header, over the layer's icon, which leaves the header room for a bigger name. */
  percentAbove?: boolean
}

type DragState = {
  pointerId: number
  startX: number
  left: number
  width: number
  active: boolean
}

const clamp01 = (value: number): number => Math.min(Math.max(value, 0), 1)

const selectLayers = (config: AppConfig): AppConfig['layers'] => config.layers

const LayerHeaderInner = ({
  layerId,
  title,
  setLayerEnabled,
  setLayerOpacity,
  setLayerBlendMode,
  onReset,
  collapsible = false,
  open = false,
  onToggleOpen,
  onRemove,
  dragHandle,
  percentAbove = false,
}: LayerHeaderProps): React.ReactElement => {
  const info = useInfo()
  const { label, icon, category, hotkey } = LAYER_REGISTRY[layerType(layerId)]
  const fillRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const frameRef = useRef<number | null>(null)

  const meta = layerMeta(useConfigSelector(selectLayers), layerId)
  const enabled = meta.enabled.value
  const opacity = meta.opacity.value
  const { blendMode } = meta

  // What the layer is actually showing: its opacity while on, nothing while off. The fill follows this, so toggling the
  // layer's icon sweeps it right to left (or back) instead of jumping, at the same rate the compositor fades the layer.
  const effective = enabled ? opacity : 0
  const displayedRef = useRef(effective)
  const initialFill = useRef(effective).current

  // Transform only: no layout reads or writes while dragging.
  const paintFill = useCallback((value: number): void => {
    displayedRef.current = value
    if (fillRef.current) fillRef.current.style.transform = `scaleX(${value})`
  }, [])

  useEffect((): (() => void) | undefined => {
    // A drag or arrow key paints the fill itself; only a change it did not paint (the layer's icon) animates.
    if (dragRef.current?.active || displayedRef.current === effective) return undefined
    let frame = 0
    let last = performance.now()
    const tick = (now: number): void => {
      paintFill(stepOpacity(displayedRef.current, effective, now - last, getParticleCrossfadeDurationMs()))
      last = now
      if (displayedRef.current !== effective) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [effective, paintFill])

  const commitOpacity = useCallback((value: number): void => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null
      setLayerOpacity(layerId, value)
    })
  }, [layerId, setLayerOpacity])

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    // The one layout read, once per drag.
    const rect = event.currentTarget.getBoundingClientRect()
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, left: rect.left, width: rect.width, active: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId || drag.width <= 0) return
    if (!drag.active) {
      if (Math.abs(event.clientX - drag.startX) < DRAG_THRESHOLD_PX) return
      // Dragging an off layer turns it on.
      if (!enabled) setLayerEnabled(layerId, true)
      drag.active = true
    }
    const value = clamp01((event.clientX - drag.left) / drag.width)
    paintFill(value)
    commitOpacity(value)
  }

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    if (!drag.active && collapsible) onToggleOpen?.()
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget) return
    // Only handle what the slider owns; everything else bubbles so forwarded hotkeys keep working.
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const next = clamp01(Math.round((opacity + (event.key === 'ArrowRight' ? KEY_STEP : -KEY_STEP)) * 100) / 100)
      if (enabled) paintFill(next)
      setLayerOpacity(layerId, next)
      return
    }
    if (collapsible && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      onToggleOpen?.()
    }
  }

  // Buttons inside the header must not start a drag or toggle the body.
  const stop = (event: React.SyntheticEvent): void => event.stopPropagation()

  const percent = Math.round(opacity * 100)

  const changeBlendMode = useCallback((mode: BlendMode): void => setLayerBlendMode(layerId, mode), [layerId, setLayerBlendMode])

  return (
    <>
      <div
        className={classNames('category-title', 'layer-header', { 'category-title--closed': collapsible && !open, 'layer-header--off': !enabled, 'layer-header--percent-above': percentAbove })}
        role='slider'
        tabIndex={0}
        aria-label={`${title} opacity`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}%${enabled ? '' : ', off'}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
      >
        <div className='layer-header__fill' ref={fillRef} style={{ transform: `scaleX(${initialFill})` }} />
        {dragHandle}
        <button
          type='button'
          className={classNames('layer-header__toggle', { 'layer-header__toggle--on': enabled })}
          style={enabled ? { color: LAYER_CATEGORY_COLORS[category] } : undefined}
          aria-label={label}
          aria-pressed={enabled}
          onPointerDown={stop}
          onPointerUp={stop}
          onClick={(event) => {
            stop(event)
            setLayerEnabled(layerId, !enabled)
          }}
        >
          <LayerIcon icon={icon} size={20} />
        </button>
        <span className='layer-header__name'>
          <span className='layer-header__title'>{title}</span>
          <HotkeyBadge hotkey={hotkey} />
        </span>
        {!percentAbove && (
          // The header is a drag slider and its click toggles the body, so the dropdown keeps its pointer events to itself.
          <span className='layer-header__blend' onPointerDown={stop} onPointerUp={stop}>
            <LayerBlendPicker title={title} blendMode={blendMode} onChange={changeBlendMode} off={!enabled} inline />
          </span>
        )}
        {!percentAbove && <span className='layer-header__percent'>{percent}%</span>}
        {collapsible && (
          <svg className={classNames('layer-header__caret', { 'layer-header__caret--open': open })} viewBox='0 0 10 6' width='10' height='6' aria-hidden='true' fill='currentColor'>
            <path d='M0 0h10L5 6z' />
          </svg>
        )}
        {onReset && (
          <button
            type='button'
            className='layer-header__reset'
            {...info('Reset this section to the preset')}
            aria-label={`Reset ${title} config`}
            onPointerDown={stop}
            onPointerUp={stop}
            onClick={(event) => {
              stop(event)
              onReset()
            }}
          >
            <ResetIcon />
          </button>
        )}
        {onRemove && (
          <button
            type='button'
            className='layer-header__remove'
            {...info('Remove this layer')}
            aria-label={`Remove ${label}`}
            onPointerDown={stop}
            onPointerUp={stop}
            onClick={(event) => {
              stop(event)
              onRemove()
            }}
          >
            <svg viewBox='0 0 10 10' width='9' height='9' aria-hidden='true' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round'>
              <path d='M1.5 1.5l7 7M8.5 1.5l-7 7' />
            </svg>
          </button>
        )}
      </div>
      {/* Outside the header, which clips what overflows it; placed against the container like the pop-out's reset button. */}
      {percentAbove && <LayerBlendPicker title={title} blendMode={blendMode} onChange={changeBlendMode} off={!enabled} />}
      {percentAbove && (
        <span className={classNames('layer-header__percent', 'layer-header__percent--above', { 'layer-header__percent--off': !enabled })} aria-hidden='true'>
          {percent}%
        </span>
      )}
    </>
  )
}

export const LayerHeader = connectConfigActions(LayerHeaderInner)
