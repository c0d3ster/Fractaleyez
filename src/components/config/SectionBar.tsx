import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './SectionBar.css'

import type { AppConfig, LayerId, LayerType } from '../../config/configDefaults'
import { layerType } from '../../config/layers'
import { usePreviewLocked } from '../presets/previewLock'
import { AddLayerList } from './AddLayerList'
import { useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { LayerUndoBar } from './LayerUndoBar'

const selectOrder = (config: AppConfig): LayerId[] => config.layers.order

/** The Add layer button and the dropdown it opens over the columns. Escape, a press anywhere else or adding a layer closes it. */
const AddLayerMenu = ({ inStack }: { inStack: readonly LayerType[] }): React.ReactElement => {
  const { addLayer } = useConfigContext()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  // A premium preview locks every control, so there would be no way to close it.
  const locked = usePreviewLocked()
  useEffect(() => {
    if (locked) setOpen(false)
  }, [locked])

  useEffect(() => {
    const root = rootRef.current
    // The pop-out's window, not the page's, which is the one that renders it.
    const view = root?.ownerDocument.defaultView
    if (!open || !root || !view) return undefined
    const onPointerDown = (event: PointerEvent): void => {
      if (!event.composedPath().includes(root)) setOpen(false)
    }
    // Only Escape is taken: every other key goes on to the hotkeys.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      buttonRef.current?.focus()
    }
    view.addEventListener('pointerdown', onPointerDown, true)
    view.addEventListener('keydown', onKeyDown, true)
    return () => {
      view.removeEventListener('pointerdown', onPointerDown, true)
      view.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  const handleAdd = useCallback((type: LayerType): void => {
    if (!addLayer(type)) return
    setOpen(false)
    // The + that was pressed goes with the dropdown.
    buttonRef.current?.focus()
  }, [addLayer])

  return (
    <div ref={rootRef} className='section-bar__add'>
      <button
        ref={buttonRef}
        type='button'
        className={`section-bar__add-button${open ? ' section-bar__add-button--open' : ''}`}
        aria-haspopup='dialog'
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        + Add layer
      </button>
      {open && (
        <div className='section-bar__menu' role='dialog' aria-label='Add a layer'>
          <AddLayerList inStack={inStack} onAdd={handleAdd} twoColumns />
        </div>
      )}
    </div>
  )
}

/** The bar over the expanded view's columns: Global over the left half; over the right the stack's size, Add layer and a removed layer's Undo. */
export const SectionBar = (): React.ReactElement => {
  const order = useConfigSelector(selectOrder)
  const inStack = useMemo(() => order.map(layerType), [order])
  return (
    <div className='section-bar'>
      <div className='section-bar__half'>
        <h2 className='section-bar__title'>Global</h2>
      </div>
      <div className='section-bar__half section-bar__half--layers'>
        <h2 className='section-bar__title'>Layers <span className='section-bar__count'>{order.length}</span></h2>
        <AddLayerMenu inStack={inStack} />
        <LayerUndoBar />
      </div>
    </div>
  )
}
