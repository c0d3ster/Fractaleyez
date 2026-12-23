import React, { useSyncExternalStore } from 'react'
import classNames from 'classnames'
import './LayerRegionButton.css'

import { AppConfig, LayerId, LayerRegion } from '../../config/configDefaults'
import { isFeatureEnabled } from '../../config/featureFlags'
import { cameraSource, CameraStatus } from '../../visualization/camera-source'
import { useConfigContext } from './context/ConfigProvider'
import { presetBaselineStore, useConfigSelector } from './context/useConfigSelector'
import { useInfo, useInfoUpdate } from './info/info'
import { nextRegion, regionButtonLabel, regionInfo, showsRegionButton } from './layerRegions'

const PERSON = 'M8 3.2a2.1 2.1 0 1 1 0 4.2a2.1 2.1 0 0 1 0-4.2ZM4 14v-1.4a4 4 0 0 1 8 0V14Z'
const FRAME = 'M3 1h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2Z'

/** What is filled is where the layer shows: the whole frame, the person in it, or the frame around the person. */
const RegionIcon = ({ region }: { region: LayerRegion }): React.ReactElement => (
  <svg viewBox='0 0 16 16' width='16' height='16' aria-hidden='true' fill='currentColor'>
    {region === 'people'
      ? (
        <>
          <path d={FRAME} fill='none' stroke='currentColor' strokeWidth='1.2' opacity='.6' />
          <path d={PERSON} />
        </>
      )
      : <path d={region === 'background' ? `${FRAME}${PERSON}` : FRAME} fillRule='evenodd' />}
  </svg>
)

type LayerRegionButtonProps = {
  layerId: LayerId
  /** The layer's name, for the accessible label. */
  label: string
  region: LayerRegion
  off?: boolean
}

const readCameraStatus = (): CameraStatus | 'retrying' => {
  const { status, retrying } = cameraSource.getState()
  return retrying ? 'retrying' : status
}
const readLoadedLayers = (): AppConfig['layers'] => presetBaselineStore.get().layers
const selectLayers = (config: AppConfig): AppConfig['layers'] => config.layers

const LayerRegionButtonInner = ({ layerId, label, region, off = false }: LayerRegionButtonProps): React.ReactElement | null => {
  const info = useInfo()
  const updateInfo = useInfoUpdate()
  const { setLayerRegion } = useConfigContext()
  const camera = useSyncExternalStore(cameraSource.subscribe, readCameraStatus)
  const loaded = useSyncExternalStore(presetBaselineStore.subscribe, readLoadedLayers)
  const current = useConfigSelector(selectLayers)

  if (!showsRegionButton({ flagOn: true, camera, current, loaded })) return null
  const cycle = (): void => {
    const next = nextRegion(region)
    setLayerRegion(layerId, next)
    updateInfo(regionInfo(next))
  }
  return (
    <button
      type='button'
      className={classNames('layer-region', { 'layer-region--off': off })}
      data-region={region}
      aria-label={regionButtonLabel(label, region)}
      {...info(regionInfo(region))}
      onClick={cycle}
    >
      <RegionIcon region={region} />
    </button>
  )
}

/**
 * Where the layer shows, as one button beside its blend picker: a click moves on to the next region. It only ever changes the layer's
 * setting, so it opens no camera prompt. With the flag off nothing is subscribed to.
 */
export const LayerRegionButton = (props: LayerRegionButtonProps): React.ReactElement | null =>
  isFeatureEnabled('peopleRegions') ? <LayerRegionButtonInner {...props} /> : null
