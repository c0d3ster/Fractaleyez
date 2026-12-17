import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './LayerList.css'

import type { AppConfig, LayerId, LayerType } from '../../config/configDefaults'
import { LAYER_REGISTRY, layerType } from '../../config/layers'
import { ParticleSpriteHud } from '../huds'
import { usePreviewLocked } from '../presets/previewLock'
import { AddLayerList } from './AddLayerList'
import { ConfigCategory } from './ConfigCategory'
import { ConfigSectionItems } from './ConfigSectionItems'
import { ConfigSubAccordion } from './ConfigSubAccordion'
import { ConfigVideoBody } from './ConfigVideoBody'
import { ConfigContextValue, useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { FractalTypePicker } from './FractalTypePicker'
import { useInfo } from './info/info'
import { LogoConfigBody } from './LogoConfigBody'
import { OrbitTypePicker } from './OrbitTypePicker'
import { ShapePad } from './ShapePad'
import type { OpenCategories } from './useOpenCategories'
import { RowHandleProps, useRowReorder } from './useRowReorder'

type LayerBodyProps = { type: LayerType; onChange: ConfigContextValue['updateConfigItem'] }

const LayerBody = ({ type, onChange }: LayerBodyProps): React.ReactElement => {
  switch (type) {
  case 'video':
    return <ConfigVideoBody />
  case 'fractal':
    // The Type picker comes before the sliders (Tour first among them), then the shape pad.
    return (
      <>
        <FractalTypePicker />
        <ConfigSectionItems name='fractal' onChange={onChange} />
        <ShapePad />
      </>
    )
  case 'orbit':
    return (
      <>
        <OrbitTypePicker />
        <ConfigSubAccordion title='orbit config'>
          <ConfigSectionItems name='orbit' onChange={onChange} />
        </ConfigSubAccordion>
        <ConfigSubAccordion title='particle config'>
          <ConfigSectionItems name='particle' onChange={onChange} />
          <ParticleSpriteHud />
        </ConfigSubAccordion>
      </>
    )
  case 'logo':
    return <LogoConfigBody />
  }
}

type DragHandleProps = { label: string; position: number; count: number; handleProps: RowHandleProps }

const DragHandle = ({ label, position, count, handleProps }: DragHandleProps): React.ReactElement => {
  const info = useInfo()
  return (
    <button
      type='button'
      className='layer-list__handle'
      aria-label={`Reorder ${label}, ${position + 1} of ${count} from the front`}
      {...info('Drag to reorder, or use the up and down arrows')}
      {...handleProps}
    >
      <svg viewBox='0 0 10 12' width='12' height='14' fill='currentColor' aria-hidden='true'>
        {[2, 6, 10].flatMap((y) => [2, 8].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r='1' />))}
      </svg>
    </button>
  )
}

const selectOrder = (config: AppConfig): LayerId[] => config.layers.order

type LayerListProps = OpenCategories & {
  /** How many of the rows to mount, front first (the sidebar mounts its hidden copy a piece at a time). */
  mounted: number
}

/** The sidebar's Layers section: the stack, front first, or in its place the list of layers to add. */
export const LayerList = ({ openCategories, toggleOpen, openCategory, mounted }: LayerListProps): React.ReactElement => {
  const { updateConfigItem, addLayer, removeLayer, moveLayer } = useConfigContext()
  const order = useConfigSelector(selectOrder)
  const ids = useMemo(() => [...order].reverse(), [order])
  const count = ids.length

  const move = (from: number, to: number): void => {
    const id = ids[from]
    if (id) moveLayer(id, count - 1 - to)
  }
  const { listRef, handleProps } = useRowReorder(ids, move)

  const [adding, setAdding] = useState(false)
  // A premium preview locks every control, Done included, and the layers should stay there to look through.
  const locked = usePreviewLocked()
  useEffect(() => {
    if (locked) setAdding(false)
  }, [locked])

  // The button that folds the section one way is gone once it has, so focus goes to the one that folds it back.
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const doneButtonRef = useRef<HTMLButtonElement>(null)
  const wasAdding = useRef(adding)
  useLayoutEffect(() => {
    if (wasAdding.current === adding) return
    wasAdding.current = adding
    const button = adding ? doneButtonRef.current : addButtonRef.current
    button?.focus()
  }, [adding])

  const handleAdd = useCallback((type: LayerType): void => {
    if (!addLayer(type)) return
    openCategory(type)
    setAdding(false)
  }, [addLayer, openCategory])

  return (
    <div className='layer-list'>
      {adding && (
        <>
          <div className='layer-list__add-head'>
            <h3 className='layer-list__add-title'>Add a layer <span className='layer-list__total'>· {count}</span></h3>
            <button ref={doneButtonRef} type='button' className='layer-list__done' onClick={() => setAdding(false)}>Done</button>
          </div>
          <AddLayerList inStack={ids.map(layerType)} onAdd={handleAdd} />
        </>
      )}
      {/* Hidden rather than unmounted: mounting every layer's controls again would hold up the visuals. */}
      <div hidden={adding}>
        <div className='layer-list__head'>
          <h3 className='layer-list__title'>Layers <span className='layer-list__count'>{count}</span></h3>
          <button ref={addButtonRef} type='button' className='layer-list__add' onClick={() => setAdding(true)}>+ Add layer</button>
        </div>
        <div ref={listRef}>
          {ids.slice(0, mounted).map((id, position) => {
            const type = layerType(id)
            const { label } = LAYER_REGISTRY[type]
            return (
              <div key={id} className='layer-list__row flow-root' data-config-entry={id}>
                <div>
                  <ConfigCategory
                    name={type}
                    layerId={id}
                    onChange={updateConfigItem}
                    isOpen={openCategories.includes(id)}
                    toggleOpen={toggleOpen}
                    onRemove={() => removeLayer(id)}
                    dragHandle={<DragHandle label={label} position={position} count={count} handleProps={handleProps(position)} />}
                    bare
                  >
                    <LayerBody type={type} onChange={updateConfigItem} />
                  </ConfigCategory>
                </div>
              </div>
            )
          })}
        </div>
        {count === 0 && <p className='layer-list__empty'>No layers yet.</p>}
      </div>
    </div>
  )
}
