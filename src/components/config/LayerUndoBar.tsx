import React, { useCallback } from 'react'
import './LayerUndoBar.css'

import type { AppConfig } from '../../config/configDefaults'
import { hasType } from '../../config/layerStack'
import { LAYER_REGISTRY, layerType } from '../../config/layers'
import { useConfigContext } from './context/ConfigProvider'
import { useRemovedLayer } from './context/layerUndoStore'
import { useConfigSelector } from './context/useConfigSelector'
import { usePreviewLocked } from '../presets/previewLock'

/** Offers the last removed layer back for a few seconds. Sits at the bottom of the positioned element around it, on any surface that removes layers. */
export const LayerUndoBar = (): React.ReactElement => {
  const { undoRemoveLayer } = useConfigContext()
  const removed = useRemovedLayer()
  // A premium preview locks every other way to change the look, and replaces the one the layer came from.
  const locked = usePreviewLocked()
  const type = removed && layerType(removed.id)
  // A hotkey or the add list can bring the layer back first, which leaves nothing to undo.
  const back = useConfigSelector(useCallback(({ layers }: AppConfig): boolean => type !== null && hasType(layers, type), [type]))

  return (
    <div className='layer-undo' role='status'>
      {type && !back && !locked && (
        <div className='layer-undo__bar'>
          <span>{LAYER_REGISTRY[type].label} removed</span>
          <button type='button' className='layer-undo__button' onClick={undoRemoveLayer}>Undo</button>
        </div>
      )}
    </div>
  )
}
