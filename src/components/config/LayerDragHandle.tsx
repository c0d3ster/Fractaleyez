import React from 'react'
import './LayerDragHandle.css'

import { useInfo } from './info/info'
import type { ReorderAxis, RowHandleProps } from './useRowReorder'

type LayerDragHandleProps = {
  label: string
  position: number
  count: number
  handleProps: RowHandleProps
  axis?: ReorderAxis
}

/** What a layer is dragged by to reorder the stack, in its header. The handlers come from `useRowReorder`. */
export const LayerDragHandle = ({ label, position, count, handleProps, axis = 'vertical' }: LayerDragHandleProps): React.ReactElement => {
  const info = useInfo()
  return (
    <button
      type='button'
      className='layer-handle'
      aria-label={`Reorder ${label}, ${position + 1} of ${count} from the front`}
      {...info(`Drag to reorder, or use the ${axis === 'vertical' ? 'up and down' : 'left and right'} arrows`)}
      {...handleProps}
    >
      <svg viewBox='0 0 10 12' width='12' height='14' fill='currentColor' aria-hidden='true'>
        {[2, 6, 10].flatMap((y) => [2, 8].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r='1' />))}
      </svg>
    </button>
  )
}
