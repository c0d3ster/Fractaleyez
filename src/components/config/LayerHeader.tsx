import React, { useCallback, useEffect, useMemo, useRef } from 'react'
import { useInfo } from './info/info'
import classNames from 'classnames'
import './LayerHeader.css'

import { ConfigContextValue, connectConfigActions } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { RemoveIcon } from './RemoveIcon'
import { ResetIcon } from './ResetIcon'
import { LayerBlendPicker } from './LayerBlendPicker'
import { LayerIcon } from './LayerIcon'
import { LayerRegionButton } from './LayerRegionButton'
import { HotkeyBadge } from '../common/HotkeyBadge'
import { AppConfig, BlendMode, LayerId } from '../../config/configDefaults'
import { layerMeta } from '../../config/layerStack'
import { LAYER_CATEGORY_COLORS, LAYER_REGISTRY, layerType } from '../../config/layers'
import { tourTarget } from '../../tour/tourTargets'
import { getParticleCrossfadeDurationMs } from '../../config/visualizer.config'
import { stepOpacity } from '../../visualization/layers/fade'
import { createLongPress } from '../mobile/longPress'
import { scheduleAfterInput } from '../../input/longPressMenu'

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
  /** Sidebar only: takes the layer out of the stack, with a × beside the reset button (the pop-out has its own above the header). */
  onRemove?: () => void
  /** What the row is dragged by to reorder it, where the rows follow the stack. It keeps its pointer events from the header's opacity drag. */
  dragHandle?: React.ReactNode
  /** Pop-out only: the blend picker and region button sit above the header, which leaves it room for a bigger name. */
  percentAbove?: boolean
  /** False leaves the blend picker and region button out (the mobile Layers tab, whose layer pages have them). */
  blend?: boolean
  /** Mobile only: runs when the header is held still. That press then no longer sets the opacity. */
  onHold?: () => void
}

type DragState = {
  pointerId: number
  startX: number
  startY: number
  left: number
  width: number
  active: boolean
  /** The pointer travelled past the drag threshold in any direction, so releasing it is not a click. */
  moved: boolean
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
  blend = true,
  onHold,
}: LayerHeaderProps): React.ReactElement => {
  const info = useInfo()
  const { label, icon, category, hotkey } = LAYER_REGISTRY[layerType(layerId)]
  const fillRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const frameRef = useRef<number | null>(null)

  const meta = layerMeta(useConfigSelector(selectLayers), layerId)
  const enabled = meta.enabled.value
  const opacity = meta.opacity.value
  const { blendMode, region } = meta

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

  const holdRef = useRef(onHold)
  useEffect(() => {
    holdRef.current = onHold
  })
  const hold = useMemo(() => createLongPress({
    onFire: () => {
      dragRef.current = null
      holdRef.current?.()
    },
  }, scheduleAfterInput), [])
  useEffect(() => () => hold.cancel(), [hold])

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    // The one layout read, once per drag.
    const rect = event.currentTarget.getBoundingClientRect()
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, left: rect.left, width: rect.width, active: false, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
    if (onHold) hold.down(event.pointerId, { x: event.clientX, y: event.clientY })
  }

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>): void => {
    hold.move(event.pointerId, { x: event.clientX, y: event.clientY })
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId || drag.width <= 0) return
    if (!drag.active) {
      const across = Math.abs(event.clientX - drag.startX)
      const down = Math.abs(event.clientY - drag.startY)
      if (!drag.moved) {
        if (Math.max(across, down) < DRAG_THRESHOLD_PX) return
        drag.moved = true
        // Only a header that can scroll (the mobile sheet, which has a hold) hands a mostly vertical move to the scroll. The
        // direction is decided once here, so a drag that turns sideways later does not set the opacity.
        if (onHold && event.pointerType === 'touch' && down > across) {
          hold.cancel()
          dragRef.current = null
          return
        }
      }
      if (across < DRAG_THRESHOLD_PX) return
      hold.cancel()
      // Dragging an off layer turns it on.
      if (!enabled) setLayerEnabled(layerId, true)
      drag.active = true
    }
    const value = clamp01((event.clientX - drag.left) / drag.width)
    paintFill(value)
    commitOpacity(value)
  }

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>): void => {
    hold.up(event.pointerId)
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    if (!drag.active && !drag.moved && collapsible) onToggleOpen?.()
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
          {...info(`Turn ${label} on or off (${hotkey.toUpperCase()})`)}
          aria-pressed={enabled}
          {...tourTarget(`switch-${layerType(layerId)}`)}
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
        {blend && !percentAbove && (
          // The header is a drag slider and its click toggles the body, so these controls keep their pointer events to themselves.
          <span className='layer-header__blend' {...tourTarget(`blend-${layerType(layerId)}`)} onPointerDown={stop} onPointerUp={stop}>
            <LayerBlendPicker title={title} blendMode={blendMode} onChange={changeBlendMode} off={!enabled} inline />
            <LayerRegionButton layerId={layerId} label={label} region={region} off={!enabled} />
          </span>
        )}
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
            <RemoveIcon />
          </button>
        )}
      </div>
      {/* Outside the header, which clips what overflows it; placed against the container like the pop-out's reset button. */}
      {blend && percentAbove && (
        <span className='layer-header__above'>
          <LayerBlendPicker title={title} blendMode={blendMode} onChange={changeBlendMode} off={!enabled} />
          <LayerRegionButton layerId={layerId} label={label} region={region} off={!enabled} />
        </span>
      )}
    </>
  )
}

export const LayerHeader = connectConfigActions(LayerHeaderInner)
