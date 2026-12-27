import React, { useCallback } from 'react'
import { useInfo } from './info/info'
import classNames from 'classnames'
import './ConfigCategory.css'

import { ConfigSectionItems, isResettableSection } from './ConfigSectionItems'
import { LayerHeader } from './LayerHeader'
import { RemoveIcon } from './RemoveIcon'
import { ResetIcon } from './ResetIcon'
import { connectConfigActions, ConfigContextValue } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { AppConfig, LayerId, LayerType } from '../../config/configDefaults'
import { layerMeta } from '../../config/layerStack'
import { LAYER_REGISTRY, layerType } from '../../config/layers'


// Categories that only matter while one layer is enabled; they grey out otherwise.
const CATEGORY_LAYER: Partial<Record<string, LayerType>> = {
  video: 'video',
  fractal: 'fractal',
  particle: 'orbit',
  orbit: 'orbit',
  logo: 'logo',
}

const LAYER_KEYS = Object.values(LAYER_REGISTRY).map(({ key }) => key)

type ConfigCategoryProps = {
  name: string
  isOpen: boolean
  // The pop-out config window: the reset icon sits above the header there, and inside it in the sidebar.
  expanded?: boolean
  toggleOpen: (name: string) => void
  onChange: (category: string, item: string, value: string | boolean) => void
  resetConfigSection: ConfigContextValue['resetConfigSection']
  resetVideoClips: ConfigContextValue['resetVideoClips']
  /** Popup column: always open. */
  popup?: boolean
  /** Skip the section's own rows; the children supply the whole body. */
  bare?: boolean
  /** The layer this section belongs to, where the surface lists the stack. Its header, and its place among the open sections, go by this id. */
  layerId?: LayerId
  /** Where the surface lists the stack: what the layer is dragged by to reorder it. */
  dragHandle?: React.ReactNode
  /** Where the surface lists the stack: takes the layer out of it, with a × beside the reset button. */
  onRemove?: () => void
  /** Drawn left of the reset button: above the header in the pop-out, inside it in the sidebar (plain sections, not a layer's header). */
  actions?: React.ReactNode
  children?: React.ReactNode
}

const ConfigCategoryInner = React.memo(({ name, isOpen, expanded = false, toggleOpen, onChange, resetConfigSection, resetVideoClips, popup = false, bare = false, layerId, dragHandle, onRemove, actions, children }: ConfigCategoryProps) => {
  const info = useInfo()
  // A layer's primary section resets every section the layer owns (Orbit also restores Particle); a secondary one resets itself.
  const resetSections = useCallback((): void => {
    const layer = LAYER_KEYS.some((key) => key === name) ? CATEGORY_LAYER[name] : undefined
    const names = layer ? Object.keys(CATEGORY_LAYER).filter((key) => CATEGORY_LAYER[key] === layer) : [name]
    names.filter(isResettableSection).forEach((section) => { void resetConfigSection(section) })
  }, [name, resetConfigSection])

  // Video is not a plain config section: its reset restores the preset's clip list.
  const hasLayerReset = isResettableSection(name) || name === 'video'

  // The layer header's own reset button (sidebar); it stops the click itself, so there is no event to take here.
  const handleLayerReset = useCallback(() => {
    if (name === 'video') {
      resetVideoClips()
      return
    }
    resetSections()
  }, [name, resetSections, resetVideoClips])

  const handleSectionReset = useCallback((event: React.MouseEvent<HTMLButtonElement>) => {
    // In the sidebar the button lives inside the header, whose click toggles the section.
    event.stopPropagation()
    handleLayerReset()
  }, [handleLayerReset])

  const handleToggle = useCallback(() => {
    toggleOpen(layerId ?? name)
  }, [layerId, name, toggleOpen])

  const categoryContentClasses = classNames('category-content', {
    'hide-content': !isOpen
  })

  // A layer's primary section carries the layer header; secondary sections (particle) keep a plain title.
  const headerLayer = layerId ?? LAYER_KEYS.find((key) => key === name)
  const owner = layerId ?? CATEGORY_LAYER[name]
  const selectDimmed = useCallback((config: AppConfig): boolean => owner !== undefined && !layerMeta(config.layers, owner).enabled.value, [owner])
  const dimmed = useConfigSelector(selectDimmed)


  const resetButton = hasLayerReset && (
    <button
      type='button'
      className={classNames('category-reset', { 'category-reset--in-header': !expanded })}
      {...info('Reset this section to the preset')}
      aria-label={`Reset ${name} config`}
      onClick={handleSectionReset}
    >
      <ResetIcon />
    </button>
  )

  return (
    <div className={classNames('category-container', { 'category-container--effects': name === 'effects', 'category-container--video': name === 'video', 'config-inactive': dimmed })}>
      {headerLayer
        ? (
          <LayerHeader
            layerId={headerLayer}
            title={name}
            collapsible={!popup}
            open={isOpen}
            onToggleOpen={handleToggle}
            onReset={!expanded && hasLayerReset ? handleLayerReset : undefined}
            percentAbove={expanded}
            dragHandle={dragHandle}
            onRemove={expanded ? undefined : onRemove}
          />
        )
        : (
          <h3 className={classNames('category-title', { 'category-title--closed': !isOpen })} onClick={handleToggle}>
            {name} config
            {/* The header's click folds the section, so a control's own click stays its own. */}
            {!expanded && actions && <span className='category-title__actions' onClick={(event) => event.stopPropagation()}>{actions}</span>}
            {!expanded && resetButton}
          </h3>
        )}
      {expanded && (
        <div className='category-actions'>
          {actions}
          {resetButton}
          {onRemove && headerLayer && (
            <button type='button' className='category-remove' {...info('Remove this layer')} aria-label={`Remove ${LAYER_REGISTRY[layerType(headerLayer)].label}`} onClick={onRemove}>
              <RemoveIcon size={11} />
            </button>
          )}
        </div>
      )}
      <div className={categoryContentClasses}>
        {!bare && <ConfigSectionItems name={name} onChange={onChange} />}
        {children}
      </div>
    </div>
  )
})

export const ConfigCategory = connectConfigActions(ConfigCategoryInner)

