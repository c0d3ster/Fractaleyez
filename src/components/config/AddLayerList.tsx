import React from 'react'
import './AddLayerList.css'

import type { LayerType } from '../../config/configDefaults'
import { LAYER_CATEGORY_COLORS, LAYER_GROUP_COLUMNS, LAYER_GROUPS, LayerGroup } from '../../config/layers'
import { HotkeyBadge } from '../common/HotkeyBadge'
import { LayerIcon } from './LayerIcon'

type AddLayerListProps = {
  /** The types already in the stack, which can't be added again. */
  inStack: readonly LayerType[]
  onAdd: (type: LayerType) => void
  /** The expanded view's dropdown: the categories side by side in two columns. */
  twoColumns?: boolean
}

type AddLayerCategoryProps = Pick<AddLayerListProps, 'inStack' | 'onAdd'> & { group: LayerGroup }

const AddLayerCategory = ({ group: { category, label: categoryLabel, layers }, inStack, onAdd }: AddLayerCategoryProps): React.ReactElement => (
  <section aria-label={categoryLabel}>
    <h4 className='add-layers__category'>{categoryLabel}</h4>
    <ul className='add-layers__types'>
      {layers.map(({ key, label, hotkey, icon, description }) => (
        <li key={key} className='add-layers__type' data-add-layer={key}>
          <span className='add-layers__icon' style={{ color: LAYER_CATEGORY_COLORS[category] }}>
            <LayerIcon icon={icon} size={20} />
          </span>
          <span className='add-layers__text'>
            <span className='add-layers__name'>{label}<HotkeyBadge hotkey={hotkey} /></span>
            <span className='add-layers__description'>{description}</span>
          </span>
          {inStack.includes(key)
            ? <span className='add-layers__in-stack'>In stack</span>
            : <button type='button' className='add-layers__add' aria-label={`Add ${label}`} onClick={() => onAdd(key)}>+</button>}
        </li>
      ))}
    </ul>
  </section>
)

/** Every layer type by category, each with a + or, when the stack has one, a note saying so. */
export const AddLayerList = ({ inStack, onAdd, twoColumns = false }: AddLayerListProps): React.ReactElement => (
  <div className={`add-layers${twoColumns ? ' add-layers--two-columns' : ''}`}>
    {(twoColumns ? LAYER_GROUP_COLUMNS : [LAYER_GROUPS]).map((groups, column) => (
      <div key={column}>
        {groups.map((group) => <AddLayerCategory key={group.category} group={group} inStack={inStack} onAdd={onAdd} />)}
      </div>
    ))}
  </div>
)
