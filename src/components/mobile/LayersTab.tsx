import React, { useCallback, useEffect, useState } from 'react'

import type { LayerId, LayerType } from '../../config/configDefaults'
import { layerMeta } from '../../config/layerStack'
import { LAYER_REGISTRY, layerType } from '../../config/layers'
import { tourTarget } from '../../tour/tourTargets'
import { useConfigContext } from '../config/context/ConfigProvider'
import { useConfigSelector } from '../config/context/useConfigSelector'
import { LayerDragHandle } from '../config/LayerDragHandle'
import { LayerHeader } from '../config/LayerHeader'
import { RemoveIcon } from '../config/RemoveIcon'
import { useLayerStack } from '../config/useLayerStack'
import { type RowHandleProps, useRowReorder } from '../config/useRowReorder'
import './LayersTab.css'

// The menu sheet's Layers tab (docs/prd/layer-picker/mobile-layers.webp): the stack, front first, and a row that opens the add grid.

const Chevron = (): React.ReactElement => (
  <svg aria-hidden='true' width={16} height={16} viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
    <path d='M9 6l6 6-6 6' />
  </svg>
)

/** How many layers the stack holds, at the top of the tab and of the add grid. */
export const LayerTotal = ({ count }: { count: number }): React.ReactElement => (
  <span className='menu-layers__total' data-layer-total={count}><strong>{count}</strong> {count === 1 ? 'layer' : 'layers'}</span>
)

type LayerRowProps = {
  id: LayerId
  position: number
  count: number
  handleProps: RowHandleProps
  /** Whether a hold has slid the row's right end away to show Remove. */
  revealed: boolean
  onHold: (id: LayerId) => void
  onRemove: (id: LayerId) => void
  onOpen: (layer: LayerType) => void
}

/** The layer header (handle, icon, name; drag across for opacity, hold for Remove) and an arrow to the layer's page. */
const LayerRow = ({ id, position, count, handleProps, revealed, onHold, onRemove, onOpen }: LayerRowProps): React.ReactElement => {
  const enabled = useConfigSelector((config) => layerMeta(config.layers, id).enabled.value)
  const type = layerType(id)
  const { label } = LAYER_REGISTRY[type]

  return (
    // A long press would otherwise open the browser's own menu on Android.
    <div className='menu-layer' {...tourTarget(`layer-${type}`)} data-menu-layer={id} data-revealed={revealed ? '' : undefined} onContextMenu={(event) => event.preventDefault()}>
      <div className={`menu-layer-row${enabled ? '' : ' menu-layer-row--off'}`}>
        <LayerHeader
          layerId={id}
          title={label}
          blend={false}
          onHold={() => onHold(id)}
          dragHandle={<LayerDragHandle label={label} position={position} count={count} handleProps={handleProps} />}
        />
        <button type='button' className='menu-layer-row__open' aria-label={`Open ${label}`} onClick={() => onOpen(type)}>
          <Chevron />
        </button>
      </div>
      {revealed && (
        <button type='button' className='menu-layer__remove' aria-label={`Remove ${label}`} data-layer-remove={id} onClick={() => onRemove(id)}>
          <RemoveIcon size={11} />
          <span>Remove</span>
        </button>
      )}
    </div>
  )
}

type LayersTabProps = { onOpen: (layer: LayerType) => void; onAdd: () => void }

export const LayersTab = ({ onOpen, onAdd }: LayersTabProps): React.ReactElement => {
  const { removeLayer } = useConfigContext()
  const { ids, moveRow } = useLayerStack()
  const { listRef, handleProps } = useRowReorder(ids, moveRow)
  const [revealed, setRevealed] = useState<LayerId | null>(null)

  // A press anywhere but on Remove itself closes it.
  useEffect(() => {
    if (revealed === null) return undefined
    const onPointerDown = ({ target }: PointerEvent): void => {
      if (target instanceof Element && target.closest('[data-layer-remove]')) return
      setRevealed(null)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    return () => document.removeEventListener('pointerdown', onPointerDown, true)
  }, [revealed])

  const remove = useCallback((id: LayerId): void => {
    setRevealed(null)
    removeLayer(id)
  }, [removeLayer])

  return (
    <div className='menu-layers' {...tourTarget('layers')}>
      <div className='menu-layers__head'>
        <LayerTotal count={ids.length} />
        {ids.length > 1 && <span className='menu-layers__hint'>front first · drag to reorder</span>}
      </div>
      <div ref={listRef} className='menu-layers__list'>
        {ids.map((id, position) => (
          <LayerRow
            key={id}
            id={id}
            position={position}
            count={ids.length}
            handleProps={handleProps(position)}
            revealed={id === revealed}
            onHold={setRevealed}
            onRemove={remove}
            onOpen={onOpen}
          />
        ))}
      </div>
      <button type='button' className='menu-layers__add' data-menu-add-layer onClick={onAdd}>+ Add layer</button>
    </div>
  )
}
