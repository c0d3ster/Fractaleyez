import React, { useCallback, useLayoutEffect, useMemo, useRef } from 'react'
import './LayerColumns.css'

import type { AppConfig, LayerId } from '../../config/configDefaults'
import { LAYER_REGISTRY, layerType } from '../../config/layers'
import { useScrollFades } from '../mobile/useScrollFades'
import { ConfigCategory } from './ConfigCategory'
import { useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { LayerColumnBody } from './LayerColumnBody'
import { LayerDragHandle } from './LayerDragHandle'
import { useRowReorder } from './useRowReorder'

const ignoreToggle = (): void => undefined

type EdgeProps = { side: 'left' | 'right'; onScroll: (columns: number) => void }

/** The fade over an edge with more columns past it, and the arrow that brings the next one in. */
const ScrollEdge = ({ side, onScroll }: EdgeProps): React.ReactElement => (
  <div className={`layer-columns__edge layer-columns__edge--${side}`}>
    <button
      type='button'
      className='layer-columns__arrow'
      aria-label={side === 'left' ? 'Show the layers to the left' : 'Show the layers to the right'}
      onClick={() => onScroll(side === 'left' ? -1 : 1)}
    >
      <svg viewBox='0 0 16 12' width='18' height='14' aria-hidden='true' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
        <path d={side === 'left' ? 'M15 6H1.5M6 1.5L1.5 6 6 10.5' : 'M1 6h13.5M10 1.5L14.5 6 10 10.5'} />
      </svg>
    </button>
  </div>
)

const selectOrder = (config: AppConfig): LayerId[] => config.layers.order

/** The expanded view's layer half: a column per layer in the stack, front first, scrolling sideways once there are more than fit. */
export const LayerColumns = (): React.ReactElement => {
  const { updateConfigItem, removeLayer, moveLayer } = useConfigContext()
  const order = useConfigSelector(selectOrder)
  const ids = useMemo(() => [...order].reverse(), [order])
  const count = ids.length

  const move = (from: number, to: number): void => {
    const id = ids[from]
    if (id) moveLayer(id, count - 1 - to)
  }
  const { listRef, handleProps } = useRowReorder(ids, move, 'horizontal')

  const scrollerRef = useRef<HTMLDivElement>(null)
  const fades = useScrollFades(scrollerRef, ids)
  const scrollByColumns = useCallback((columns: number): void => {
    const width = listRef.current?.firstElementChild?.getBoundingClientRect().width ?? 0
    scrollerRef.current?.scrollBy({ left: columns * width, behavior: 'smooth' })
  }, [listRef])

  // A layer that comes in at the front is brought into view, wherever it was added from.
  const shown = useRef(ids)
  useLayoutEffect(() => {
    const [front] = ids
    const isNew = front !== undefined && !shown.current.includes(front)
    shown.current = ids
    if (isNew) scrollerRef.current?.scrollTo({ left: 0, behavior: 'smooth' })
  }, [ids])

  return (
    <div className='layer-columns'>
      <div ref={scrollerRef} className='layer-columns__scroller'>
        <div ref={listRef} className='layer-columns__list'>
          {ids.map((id, position) => {
            const type = layerType(id)
            return (
              <div key={id} className='config-column' data-layer-column={id}>
                <ConfigCategory
                  name={type}
                  layerId={id}
                  onChange={updateConfigItem}
                  isOpen
                  toggleOpen={ignoreToggle}
                  onRemove={() => removeLayer(id)}
                  dragHandle={<LayerDragHandle label={LAYER_REGISTRY[type].label} position={position} count={count} handleProps={handleProps(position)} axis='horizontal' />}
                  expanded
                  popup
                  bare
                >
                  <LayerColumnBody type={type} onChange={updateConfigItem} />
                </ConfigCategory>
              </div>
            )
          })}
        </div>
      </div>
      {count === 0 && <p className='layer-columns__empty'>No layers yet.</p>}
      {fades.left && <ScrollEdge side='left' onScroll={scrollByColumns} />}
      {fades.right && <ScrollEdge side='right' onScroll={scrollByColumns} />}
    </div>
  )
}
