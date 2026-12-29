import React, { startTransition, useEffect, useState } from 'react'

import { AutoSwitch } from './AutoSwitch'
import { ColorConfigBody } from './ColorConfigBody'
import { ConfigCategory } from './ConfigCategory'
import { LayerList } from './LayerList'
import { connectConfigActions, ConfigContextValue } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import type { AppConfig } from '../../config/configDefaults'
import { GLOBAL_ORDER, GlobalKey } from '../../config/layers'
import type { OpenCategories } from './useOpenCategories'
import { UserConfigBody } from './UserConfigBody'
import { AudioAnalysis } from '../huds/AudioAnalysis'
import { tourTarget } from '../../tour/tourTargets'
import { nextIdle } from '../../utils/afterStartup'

type ConfigAccordionProps = OpenCategories & {
  /** Mount the categories one per idle period (the sidebar mounts its hidden copy this way); otherwise all at once. */
  progressive?: boolean
  updateConfigItem: ConfigContextValue['updateConfigItem']
}

type GlobalSectionProps = {
  section: GlobalKey
  onChange: ConfigAccordionProps['updateConfigItem']
  isOpen: boolean
  toggleOpen: (id: string) => void
}

const GlobalSection = ({ section, ...rest }: GlobalSectionProps): React.ReactElement => {
  const shared = { name: section, ...rest }
  switch (section) {
  case 'user':
    return <ConfigCategory {...shared} bare><UserConfigBody /></ConfigCategory>
  case 'color':
    return <ConfigCategory {...shared} bare><ColorConfigBody /></ConfigCategory>
  case 'effects':
    return <ConfigCategory {...shared} actions={<AutoSwitch small />} />
  case 'audio':
    return <ConfigCategory {...shared}><AudioAnalysis surface='sidebar' /></ConfigCategory>
  default:
    return <ConfigCategory {...shared} />
  }
}

const selectLayerCount = (config: AppConfig): number => config.layers.order.length

const ConfigAccordionInner = ({ updateConfigItem, openCategories, toggleOpen, openCategory, progressive = false }: ConfigAccordionProps): React.ReactElement => {
  // How many categories are mounted: all of them unless progressive, when one more joins per idle period, each render a transition, so
  // mounting the whole accordion never holds one frame of the visuals. Turning progressive off (the sidebar opened) mounts the rest at once.
  // Once all are, it stays that way, so a layer added later shows at once.
  const [mounted, setMounted] = useState(progressive ? 1 : Infinity)
  const total = GLOBAL_ORDER.length + useConfigSelector(selectLayerCount)
  useEffect(() => {
    if (mounted === Infinity) return undefined
    if (!progressive || mounted >= total) {
      setMounted(Infinity)
      return undefined
    }
    let cancelled = false
    void nextIdle().then(() => {
      if (!cancelled) startTransition(() => setMounted((count) => count + 1))
    })
    return () => {
      cancelled = true
    }
  }, [mounted, progressive, total])

  return (
    <>
      {GLOBAL_ORDER.slice(0, mounted).map((section) => (
        <div key={section} className='flow-root' data-config-entry={section} {...tourTarget(`section-${section}`)}>
          <div>
            <GlobalSection section={section} onChange={updateConfigItem} isOpen={openCategories.includes(section)} toggleOpen={toggleOpen} />
          </div>
        </div>
      ))}
      {mounted > GLOBAL_ORDER.length && (
        <LayerList openCategories={openCategories} toggleOpen={toggleOpen} openCategory={openCategory} mounted={mounted - GLOBAL_ORDER.length} />
      )}
    </>
  )
}

export const ConfigAccordion = connectConfigActions(ConfigAccordionInner)
