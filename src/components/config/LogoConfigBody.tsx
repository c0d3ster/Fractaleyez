import React, { useState } from 'react'
import { ConfigSectionItems } from './ConfigSectionItems'
import { LogoPad } from './LogoPad'
import { LogoSpritePicker } from './LogoSpritePicker'
import { LogoTypePicker } from './LogoTypePicker'
import { connectConfigActions, ConfigContextValue } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { getBloomShape } from '../../visualization/layers/logo-bloom'
import './LogoConfigBody.css'

/** The four knobs every Bloom shape reads. */
export const LOGO_BLOOM_KNOBS = ['bloomCopies', 'bloomShrink', 'bloomReach', 'bloomTwist'] as const

type ActionsProps = {
  updateConfigItem: ConfigContextValue['updateConfigItem']
}

/** Two pills on one row: 3D and Lean for Single and Zoom; Lean and Cycle for a Bloom shape, which is flat, so 3D would do nothing. */
export const LogoMotionChips = connectConfigActions(({ updateConfigItem }: ActionsProps): React.ReactElement => {
  const bloom = useConfigSelector((config) => getBloomShape(config.logo.type.value) !== undefined)
  return (
    <div className='config-checkbox-row'>
      <ConfigSectionItems name='logo' only={bloom ? ['lean', 'bloomCycle'] : ['threeD', 'lean']} onChange={updateConfigItem} />
    </div>
  )
})

/** The Bloom shape's four knobs; Single and Zoom have none, so it says where they come from. */
export const LogoShapeKnobs = connectConfigActions(({ updateConfigItem }: ActionsProps): React.ReactElement => {
  const bloom = useConfigSelector((config) => getBloomShape(config.logo.type.value) !== undefined)
  if (!bloom) return <p className='logo-config__note'>Pick Ring, Edge, Tree or Spiral above to shape a bloom.</p>
  return <ConfigSectionItems name='logo' only={LOGO_BLOOM_KNOBS} onChange={updateConfigItem} />
})

export type LogoTab = 'image' | 'motion' | 'shape'

export const LOGO_TABS: { id: LogoTab; label: string }[] = [
  { id: 'image', label: 'Image' },
  { id: 'motion', label: 'Motion' },
  { id: 'shape', label: 'Shape' },
]

const LogoConfigBodyInner = ({ updateConfigItem }: ActionsProps): React.ReactElement => {
  const [tab, setTab] = useState<LogoTab>('image')
  return (
    <>
      <LogoTypePicker />
      <div className='logo-config__tabs' role='tablist' aria-label='Logo settings'>
        {LOGO_TABS.map(({ id, label }) => (
          <button
            key={id}
            type='button'
            role='tab'
            aria-selected={tab === id}
            className={`logo-config__tab${tab === id ? ' logo-config__tab--active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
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
          </>
        )}
        {tab === 'shape' && <LogoShapeKnobs />}
      </div>
    </>
  )
}

/**
 * The Logo config: the Type picker on top, then Image (the logo image and the pad), Motion (3D and Lean, or Lean and Cycle for a Bloom shape, then Size, Spin
 * and Shake) and Shape (the Bloom shape's four knobs), the same tabs as the mobile logo page (docs/prd/layer-picker.md).
 */
export const LogoConfigBody = connectConfigActions(LogoConfigBodyInner)
