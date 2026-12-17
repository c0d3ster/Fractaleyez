import React from 'react'

import type { LayerType } from '../../config/configDefaults'
import { LAYER_CATEGORY_COLORS, LAYER_GROUPS, type LayerDescriptor } from '../../config/layers'
import { LayerIcon } from '../config/LayerIcon'
import './AddLayerGrid.css'

// The Layers tab's add grid (docs/prd/layer-picker/mobile-add.webp): a tile per layer type, grouped by category, two categories
// side by side.

const CheckIcon = (): React.ReactElement => (
  <svg className='add-grid__check' aria-hidden='true' width={14} height={14} viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='3' strokeLinecap='round' strokeLinejoin='round'>
    <path d='M5 12.5l5 5 9-11' />
  </svg>
)

type AddLayerTileProps = { layer: LayerDescriptor; inStack: boolean; onAdd: (type: LayerType) => void }

/** The whole tile adds the layer. One the stack already has shows a check in its corner and can't be added again. */
const AddLayerTile = ({ layer: { key, label, icon, category }, inStack, onAdd }: AddLayerTileProps): React.ReactElement => (
  <button
    type='button'
    className='add-grid__tile'
    aria-label={inStack ? `${label}, in the stack` : `Add ${label}`}
    disabled={inStack}
    data-add-layer={key}
    onClick={() => onAdd(key)}
  >
    {inStack && <CheckIcon />}
    <span className='add-grid__icon' style={{ color: LAYER_CATEGORY_COLORS[category] }}>
      <LayerIcon icon={icon} size={26} />
    </span>
    <span className='add-grid__name'>{label}</span>
    {!inStack && <span className='add-grid__plus' aria-hidden='true'>+</span>}
  </button>
)

type AddLayerGridProps = { inStack: readonly LayerType[]; onAdd: (type: LayerType) => void }

export const AddLayerGrid = ({ inStack, onAdd }: AddLayerGridProps): React.ReactElement => (
  <div className='add-grid'>
    {LAYER_GROUPS.map(({ category, label, layers }) => (
      <section key={category} aria-label={label}>
        <h4 className='add-grid__category'>{label}</h4>
        <div className='add-grid__tiles'>
          {layers.map((layer) => <AddLayerTile key={layer.key} layer={layer} inStack={inStack.includes(layer.key)} onAdd={onAdd} />)}
        </div>
      </section>
    ))}
  </div>
)
