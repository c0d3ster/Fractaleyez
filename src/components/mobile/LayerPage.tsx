import React, { useEffect, useRef } from 'react'

import type { LayerType } from '../../config/configDefaults'
import { LAYER_REGISTRY } from '../../config/layers'
import { cameraSource, canChooseFacing, type CameraFacing } from '../../visualization/camera-source'
import { ConfigSectionItems } from '../config/ConfigSectionItems'
import { ConfigVideoBody, type LiveExtrasProps, useCameraState } from '../config/ConfigVideoBody'
import { useConfigContext } from '../config/context/ConfigProvider'
import { useConfigSelector } from '../config/context/useConfigSelector'
import { FractalTypePicker } from '../config/FractalTypePicker'
import { OrbitTypePicker } from '../config/OrbitTypePicker'
import { PeopleConfigBody } from '../config/PeopleConfigBody'
import { LayerHeader } from '../config/LayerHeader'
import { type LayerSubTab, showsSubTabs, SUB_TAB_LABELS } from '../config/subTabs'
import { useLayerSubTabs } from '../config/LayerTabs'
import { LogoPad } from '../config/LogoPad'
import { LogoSpritePicker } from '../config/LogoSpritePicker'
import { LogoTypePicker } from '../config/LogoTypePicker'
import { LogoMotionChips, LogoTypeKnobs } from '../config/LogoConfigBody'
import { FractalTypeKnobs, OrbitTypeKnobs } from '../config/TypeKnobs'
import { usePreviewLocked } from '../presets/previewLock'
import { useInert } from '../../utils/useInert'
import { LogoOutlineControls, LogoReachKnobs, showsLogoOutlines } from '../config/LogoOutlineControls'
import { tourTarget } from '../../tour/tourTargets'
import { isLiveClip } from '../../config/video.config'
import { isFeatureEnabled } from '../../config/featureFlags'
import { getBloomShape } from '../../visualization/layers/logo-bloom'
import { ShapePad } from '../config/ShapePad'
import { ParticleSpriteHud } from '../huds'
import { cameraGaveUp, cameraLine, ONE_SLIDER_SETS } from './layerPages'
import { OneSliderSection } from './OneSliderSection'
import { useLayerReset } from './useLayerReset'
import './LayerPage.css'

// A layer's page in the menu sheet (docs/mobile-design/MenuLayerDetail.html and the Fractal, Orbit and Logo screens): the back button
// and the page's sub-tabs at the top, the layer's header row, then the sub-tab's controls. The controls are the desktop's, laid
// out for the sheet's fixed height; Logo Motion, Logo Pad and Video have no design yet and follow the same patterns.

export const BackIcon = (): React.ReactElement => (
  <svg aria-hidden='true' width={18} height={18} viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'>
    <path d='M15 6l-6 6 6 6' />
  </svg>
)

type LayerPageHeadProps = {
  layer: LayerType
  subTab: LayerSubTab | null
  onSubTab: (subTab: LayerSubTab) => void
  onBack: () => void
  onRemove: () => void
}

/** The layer's header: icon, blend, region, reset and the × that takes the layer out of the stack. */
const LayerPageRow = ({ layer, onRemove }: { layer: LayerType; onRemove: () => void }): React.ReactElement => {
  const enabled = useConfigSelector((config) => config.layers.meta[layer].enabled.value)
  const reset = useLayerReset(layer)
  // In the sheet's head, outside the frame that locks the page during a premium preview.
  const rowRef = useRef<HTMLDivElement>(null)
  useInert(rowRef, usePreviewLocked())
  return (
    <div ref={rowRef} className={`menu-layer-row menu-layer-row--page${enabled ? '' : ' menu-layer-row--off'}`} data-menu-layer-page-row={layer}>
      <LayerHeader layerId={layer} title={LAYER_REGISTRY[layer].label} onReset={reset} onRemove={onRemove} />
    </div>
  )
}

/**
 * The page's top: the back button beside the layer's header, which says which layer this is, and under it the sub-tabs as a segmented
 * control, when the layer has any. Both stay put while the page scrolls.
 */
export const LayerPageHead = ({ layer, subTab, onSubTab, onBack, onRemove }: LayerPageHeadProps): React.ReactElement => {
  const { tabs, current } = useLayerSubTabs(layer, subTab)
  const { label } = LAYER_REGISTRY[layer]
  return (
    <div className='sheet-page-head sheet-page-head--layer'>
      <div className='sheet-page-head__row'>
        <button type='button' className='sheet-back' aria-label='Back to Layers' {...tourTarget('menu-layers')} onClick={onBack}>
          <BackIcon />
        </button>
        <LayerPageRow layer={layer} onRemove={onRemove} />
      </div>
      {showsSubTabs(tabs) && (
        <div className='sheet-segments' role='tablist' aria-label={`${label} sections`}>
          {tabs.map((tab) => (
            <button
              key={tab}
              type='button'
              role='tab'
              className='sheet-segment'
              aria-selected={tab === current}
              data-layer-subtab={tab}
              {...tourTarget(`tab-${layer}-${tab}`)}
              onClick={() => onSubTab(tab)}
            >
              {SUB_TAB_LABELS[tab]}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/** The Morph slider on top, then the Shape pad beside Morph | Manual and the named shapes (FractalShape.html). */
const FractalShape = (): React.ReactElement => {
  const { updateConfigItem } = useConfigContext()
  return (
    <div className='layer-page__shape' {...tourTarget('morph')}>
      <FractalTypeKnobs>
        <div className='sheet-slider'>
          <ConfigSectionItems name='fractal' only={['tour']} onChange={updateConfigItem} />
        </div>
        <ShapePad compact />
      </FractalTypeKnobs>
    </div>
  )
}

const lockReach = (item: string, slider: React.ReactElement): React.ReactElement =>
  (item === 'reach' ? <LogoReachKnobs>{slider}</LogoReachKnobs> : slider)

/** Motion: the desktop's two pills (3D and Lean, or Lean and Cycle for a Bloom shape), then Size, Spin, Shake and the Outline Reach on the one slider, then the outline effects' chips. */
const LogoMotion = (): React.ReactElement => {
  // The Outline Reach is on the one slider only where the outline effects show at all.
  const hasOutlines = useConfigSelector(({ logo }) => showsLogoOutlines(isFeatureEnabled('peopleEffects'), logo))
  const { logoMotion } = ONE_SLIDER_SETS
  return (
    <>
      <LogoMotionChips />
      <OneSliderSection {...logoMotion} items={hasOutlines ? logoMotion.items : logoMotion.items.filter((item) => item !== 'reach')} wrapSlider={lockReach} />
      <LogoOutlineControls withReach={false} />
    </>
  )
}

/** Shape: the Bloom shape's four knobs; Single and Zoom have none, so it says where they come from. */
const LogoShape = (): React.ReactElement => {
  const bloom = useConfigSelector((config) => getBloomShape(config.logo.type.value) !== undefined)
  if (!bloom) return <p className='layer-page__note'>Pick Ring, Edge, Tree or Spiral above to shape a bloom.</p>
  return <LogoTypeKnobs><OneSliderSection {...ONE_SLIDER_SETS.logoBloom} /></LogoTypeKnobs>
}

const FACINGS: readonly { id: CameraFacing; label: string }[] = [
  { id: 'user', label: 'Front' },
  { id: 'environment', label: 'Rear' },
]

/**
 * Under the Video cards (the camera is the live card): Front | Rear once the phone shows it has more than one camera, and a status line
 * while the camera is on or after it gave up. A camera that is blocked turns the live card back off, and the line says why.
 */
const CameraExtras = ({ active }: LiveExtrasProps): React.ReactElement | null => {
  const { toggleLiveVideo } = useConfigContext()
  const camera = useCameraState()
  const gaveUp = active && cameraGaveUp(camera)

  useEffect(() => {
    // The tour may have turned it off already, and a second toggle would turn it back on.
    if (gaveUp && window.config.video.clips.some(isLiveClip)) toggleLiveVideo()
  }, [gaveUp, toggleLiveVideo])

  if (!active && !cameraGaveUp(camera)) return null
  const facing = camera.facing ?? 'user'
  return (
    <div className='video-camera' data-camera={camera.status}>
      {active && canChooseFacing(camera.devices) && (
        <div className='sheet-segments video-camera__facing' role='group' aria-label='Camera'>
          {FACINGS.map(({ id, label }) => (
            <button
              key={id}
              type='button'
              className='sheet-segment'
              aria-pressed={id === facing}
              data-camera-facing={id}
              onClick={() => cameraSource.setFacing(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <p className='video-camera__info' role='status'>{cameraLine(camera, active)}</p>
    </div>
  )
}

/** The clips and the camera as one set of cards, as on desktop. */
const VideoPage = (): React.ReactElement => (
  <div className='menu-config-items video-clips'>
    <ConfigVideoBody LiveExtras={CameraExtras} />
  </div>
)

const PageBody = ({ layer, subTab }: { layer: LayerType; subTab: LayerSubTab | null }): React.ReactElement | null => {
  switch (layer) {
  case 'fractal':
    return subTab === 'type' ? <FractalTypePicker expanded grid /> : <FractalShape />
  case 'orbit':
    if (subTab === 'particles') return <OneSliderSection {...ONE_SLIDER_SETS.orbitParticles} />
    if (subTab === 'sprites') return <ParticleSpriteHud pickerOnly />
    // The Type row sits above the knobs it renames, compact, instead of taking a fourth sub-tab.
    return (
      <>
        <OrbitTypePicker compact />
        <div {...tourTarget('knobs')}>
          <OrbitTypeKnobs><OneSliderSection {...ONE_SLIDER_SETS.orbitShape} /></OrbitTypeKnobs>
        </div>
      </>
    )
  case 'logo':
    // The Type picker stays on top whichever tab is open.
    return (
      <>
        <LogoTypePicker compact />
        {subTab === 'motion' && <LogoMotion />}
        {subTab === 'shape' && <LogoShape />}
        {subTab !== 'motion' && subTab !== 'shape' && (
          <>
            <LogoSpritePicker />
            <div className='layer-page__pad'><LogoPad /></div>
          </>
        )}
      </>
    )
  case 'video':
    // Clips | People, when the layer has its People tab.
    return subTab === 'people' ? <div className='menu-config-items video-people'><PeopleConfigBody /></div> : <VideoPage />
  default:
    return null
  }
}

type LayerPageProps = { layer: LayerType; subTab: LayerSubTab | null }

/** The layer's controls. Its header and sub-tabs are the sheet's head (LayerPageHead). */
export const LayerPage = ({ layer, subTab }: LayerPageProps): React.ReactElement => {
  const { current } = useLayerSubTabs(layer, subTab)
  return (
    <div className='menu-layer-page' {...tourTarget(`section-${layer}`)} data-layer-page={layer} data-layer-subtab-page={current ?? layer}>
      {/* Keyed by sub-tab, so each one-slider section opens on its first setting. */}
      <PageBody key={current ?? layer} layer={layer} subTab={current} />
    </div>
  )
}
