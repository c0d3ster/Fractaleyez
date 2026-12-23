import React, { useSyncExternalStore } from 'react'
import classNames from 'classnames'
import './LayerRegionButton.css'

import { AppConfig, LayerId, LayerRegion } from '../../config/configDefaults'
import { isFeatureEnabled } from '../../config/featureFlags'
import { cameraSource, CameraStatus } from '../../visualization/camera-source'
import { useConfigContext } from './context/ConfigProvider'
import { presetBaselineStore, useConfigSelector } from './context/useConfigSelector'
import { useInfo, useInfoUpdate } from './info/info'
import { peopleRegions } from '../../visualization/person-mask'
import { regionButtonLabel, regionClick, regionInfo, regionNotice, showsRegionButton } from './layerRegions'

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
  const regions = useSyncExternalStore(peopleRegions.subscribe, peopleRegions.getState)

  if (!showsRegionButton({ flagOn: true, camera, current, loaded })) return null
  // A layer that is off keeps its region but uses nothing, so it has nothing to report.
  const notice = off ? null : regionNotice(region, regions)
  const click = (): void => {
    const next = regionClick(region, off ? 'off' : regions.phase, regions.canRetry)
    if (next.starts) peopleRegions.request()
    if (next.region !== region) setLayerRegion(layerId, next.region)
    updateInfo(regionInfo(next.region))
  }
  return (
    <button
      type='button'
      className={classNames('layer-region', { 'layer-region--off': off })}
      data-region={region}
      aria-label={[regionButtonLabel(label, region), notice].filter(Boolean).join('. ')}
      {...info(notice ?? regionInfo(region))}
      onClick={click}
    >
      <RegionIcon region={region} />
      {notice && <span className={classNames('layer-region__mark', `layer-region__mark--${regions.phase}`)} aria-hidden='true' />}
    </button>
  )
}

/**
 * Where the layer shows, as one button beside its blend picker: a click moves on to the next region. Picking People or Background here is
 * what lets the app download the model and open the camera (PeopleRegions). A dot marks a region that is not showing yet, or cannot. With
 * the flag off nothing is subscribed to.
 */
export const LayerRegionButton = (props: LayerRegionButtonProps): React.ReactElement | null =>
  isFeatureEnabled('peopleRegions') ? <LayerRegionButtonInner {...props} /> : null
