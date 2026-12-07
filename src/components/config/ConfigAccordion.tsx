import React, { startTransition, useEffect, useState } from 'react'

import { ConfigCategory } from '../config/ConfigCategory'
import { ConfigSectionItems } from './ConfigSectionItems'
import { ConfigSubAccordion } from './ConfigSubAccordion'
import { ConfigVideoBody } from './ConfigVideoBody'
import { ColorConfigBody } from './ColorConfigBody'
import { LogoConfigBody } from './LogoConfigBody'
import { FractalTypePicker } from './FractalTypePicker'
import { OrbitTypePicker } from './OrbitTypePicker'
import { ShapePad } from './ShapePad'
import { AutoSwitch } from './AutoSwitch'
import { ParticleSpriteHud } from '../huds'
import { connectConfigActions } from './context/ConfigProvider'
import { DISPLAY_ORDER, DisplayKey } from '../../config/layers'
import type { OpenCategories } from './useOpenCategories'
import { nextIdle } from '../../utils/afterStartup'

type ConfigAccordionProps = OpenCategories & {
  /** Mount the categories one per idle period (the sidebar mounts its hidden copy this way); otherwise all at once. */
  progressive?: boolean
  updateConfigItem: (category: string, item: string, value: string | boolean | number) => void
}

type EntryProps = {
  entry: DisplayKey
  onChange: ConfigAccordionProps['updateConfigItem']
  isOpen: boolean
  toggleOpen: (id: string) => void
}

const Entry = ({ entry, onChange, isOpen, toggleOpen }: EntryProps): React.ReactElement | null => {
  const shared = { name: entry, onChange, isOpen, toggleOpen }
  switch (entry) {
  case 'color':
    return <ConfigCategory {...shared} bare><ColorConfigBody /></ConfigCategory>
  case 'video':
    return <ConfigCategory {...shared} bare><ConfigVideoBody /></ConfigCategory>
  case 'fractal':
    // The Type picker comes before the sliders (Tour first among them), then the shape pad.
    return (
      <ConfigCategory {...shared} bare>
        <FractalTypePicker />
        <ConfigSectionItems name='fractal' onChange={onChange} />
        <ShapePad />
      </ConfigCategory>
    )
  case 'effects':
    return <ConfigCategory {...shared}><AutoSwitch /></ConfigCategory>
  case 'orbit':
    return (
      <ConfigCategory {...shared} bare>
        <OrbitTypePicker />
        <ConfigSubAccordion title='orbit config'>
          <ConfigSectionItems name='orbit' onChange={onChange} />
        </ConfigSubAccordion>
        <ConfigSubAccordion title='particle config'>
          <ConfigSectionItems name='particle' onChange={onChange} />
          <ParticleSpriteHud />
        </ConfigSubAccordion>
      </ConfigCategory>
    )
  case 'logo':
    return <ConfigCategory {...shared} bare><LogoConfigBody /></ConfigCategory>
  default:
    return <ConfigCategory {...shared} />
  }
}

const ConfigAccordionInner = ({ updateConfigItem, openCategories, toggleOpen, progressive = false }: ConfigAccordionProps): React.ReactElement => {
  // How many categories are mounted: all of them unless progressive, when one more joins per idle period, each render a transition, so
  // mounting the whole accordion never holds one frame of the visuals. Turning progressive off (the sidebar opened) mounts the rest at once.
  const [mounted, setMounted] = useState(progressive ? 1 : DISPLAY_ORDER.length)
  useEffect(() => {
    if (mounted >= DISPLAY_ORDER.length) return undefined
    if (!progressive) {
      setMounted(DISPLAY_ORDER.length)
      return undefined
    }
    let cancelled = false
    void nextIdle().then(() => {
      if (!cancelled) startTransition(() => setMounted((count) => count + 1))
    })
    return () => {
      cancelled = true
    }
  }, [mounted, progressive])

  return (
    <>
      {DISPLAY_ORDER.slice(0, mounted).map((entry) => (
        <div key={entry} className='flow-root' data-config-entry={entry}>
          <div>
            <Entry entry={entry} onChange={updateConfigItem} isOpen={openCategories.includes(entry)} toggleOpen={toggleOpen} />
          </div>
        </div>
      ))}
    </>
  )
}

export const ConfigAccordion = connectConfigActions(ConfigAccordionInner)
