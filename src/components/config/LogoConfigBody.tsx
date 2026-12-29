import React from 'react'
import { ConfigSectionItems } from './ConfigSectionItems'
import { LayerTabs, useLayerSubTabs } from './LayerTabs'
import { LogoOutlineControls } from './LogoOutlineControls'
import { LogoPad } from './LogoPad'
import { LogoSpritePicker } from './LogoSpritePicker'
import { OptionKnobs } from '../upgrade/OptionKnobs'
import { LogoTypePicker, logoTypeName } from './LogoTypePicker'
import { usePickedSubTab } from './subTabBus'
import { connectConfigActions, ConfigContextValue } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { getBloomShape } from '../../visualization/layers/logo-bloom'
import './LogoConfigBody.css'

/** The four knobs every Bloom shape reads. */
export const LOGO_BLOOM_KNOBS = ['bloomCopies', 'bloomShrink', 'bloomReach', 'bloomTwist'] as const

/** Controls only a Bloom shape reads: locked with a shape the plan doesn't include. */
export const LogoTypeKnobs = ({ children }: { children: React.ReactNode }): React.ReactElement => {
  const type = useConfigSelector((config) => config.logo.type.value)
  const name = useConfigSelector((config) => logoTypeName(config, type))
  return <OptionKnobs group='logoType' option={type} name={name}>{children}</OptionKnobs>
}

type ActionsProps = {
  updateConfigItem: ConfigContextValue['updateConfigItem']
}

/** Two pills on one row: 3D and Lean for Single and Zoom; Cycle and Lean for a Bloom shape, which is flat, so 3D would do nothing. Lean stays second either way. */
export const LogoMotionChips = connectConfigActions(({ updateConfigItem }: ActionsProps): React.ReactElement => {
  const bloom = useConfigSelector((config) => getBloomShape(config.logo.type.value) !== undefined)
  return (
    <div className='config-checkbox-row'>
      {bloom
        ? <LogoTypeKnobs><ConfigSectionItems name='logo' only={['bloomCycle']} onChange={updateConfigItem} /></LogoTypeKnobs>
        : <ConfigSectionItems name='logo' only={['threeD']} onChange={updateConfigItem} />}
      <ConfigSectionItems name='logo' only={['lean']} onChange={updateConfigItem} />
    </div>
  )
})

/** The Bloom shape's four knobs; Single and Zoom have none, so it says where they come from. */
export const LogoShapeKnobs = connectConfigActions(({ updateConfigItem }: ActionsProps): React.ReactElement => {
  const bloom = useConfigSelector((config) => getBloomShape(config.logo.type.value) !== undefined)
  if (!bloom) return <p className='logo-config__note'>Pick Ring, Edge, Tree or Spiral above to shape a bloom.</p>
  return <LogoTypeKnobs><ConfigSectionItems name='logo' only={LOGO_BLOOM_KNOBS} onChange={updateConfigItem} /></LogoTypeKnobs>
})

const LogoConfigBodyInner = ({ updateConfigItem }: ActionsProps): React.ReactElement => {
  const [picked, setPicked] = usePickedSubTab('logo')
  const { tabs, current: tab } = useLayerSubTabs('logo', picked)
  return (
    <>
      <LogoTypePicker />
      <LayerTabs layer='logo' tabs={tabs} current={tab} onPick={setPicked} />
      <div role='tabpanel'>
        {tab === 'image' && (
          <>
            <LogoSpritePicker />
            <LogoPad />
          </>
        )}
        {tab === 'motion' && (
          <>
            <LogoMotionChips />
            <ConfigSectionItems name='logo' only={['size', 'spinSpeed', 'shake']} onChange={updateConfigItem} />
            <LogoOutlineControls />
          </>
        )}
        {tab === 'shape' && <LogoShapeKnobs />}
      </div>
    </>
  )
}

/**
 * The Logo config: the Type picker on top, then Image (the logo image and the pad), Motion (3D and Lean, or Lean and Cycle for a Bloom shape, then Size, Spin
 * and Shake, then the outline effects) and Shape (the Bloom shape's four knobs), the same tabs as the mobile logo page (docs/prd/layer-picker.md).
 */
export const LogoConfigBody = connectConfigActions(LogoConfigBodyInner)
