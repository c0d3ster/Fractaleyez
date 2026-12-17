import { useCallback, useMemo } from 'react'

import type { AppConfig, LayerId } from '../../config/configDefaults'
import { useConfigContext } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'

const selectOrder = (config: AppConfig): LayerId[] => config.layers.order

type LayerStack = {
  /** The layers in the stack, front first, as every surface lists them. */
  ids: LayerId[]
  /** Moves a layer between two places of that list, for `useRowReorder`. */
  moveRow: (from: number, to: number) => void
}

/** The stack as a list reads it: front first, where the config keeps it back to front. */
export const useLayerStack = (): LayerStack => {
  const { moveLayer } = useConfigContext()
  const order = useConfigSelector(selectOrder)
  const ids = useMemo(() => [...order].reverse(), [order])
  const moveRow = useCallback((from: number, to: number): void => {
    const id = ids[from]
    if (id) moveLayer(id, ids.length - 1 - to)
  }, [ids, moveLayer])
  return { ids, moveRow }
}
