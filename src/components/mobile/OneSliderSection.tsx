import React, { useCallback, useLayoutEffect, useRef, useState } from 'react'

import { type AppConfig, type ConfigItem, configDefaults } from '../../config/configDefaults'
import { ConfigSectionItems, formatSliderValue } from '../config/ConfigSectionItems'
import { useConfigContext } from '../config/context/ConfigProvider'
import { shallowEqual } from '../config/context/configStore'
import { useConfigSelector } from '../config/context/useConfigSelector'
import { type OneSliderSet, resolveOneSliderItem } from './layerPages'
import { rememberedSliderItem, rememberSliderItem } from './menuMemory'
import { scrollLeftToShow } from './menuSheetState'
import { useScrollFades } from './useScrollFades'
import { getOrbitType, orbitKnobText, type OrbitKnob } from '../../visualization/orbit-types'

// The one-slider pattern (docs/mobile-design/OrbitShape.html, OrbitParticles.html): a sideways row of buttons, each a setting's name
// and value, and one large slider under them for the selected one. The slider is the section's own row from ConfigSectionItems
// (`only` the selected item), so the particle load zones, the red-zone confirmation, the ghost thumb and the double-tap reset
// are the desktop's, not a copy of them. A setting the desktop draws as a dial (the logo's Spin Speed) is that dial here too.

// The selected button is scrolled clear of the edge fades (40px, the right one ending 16px early where the row runs under the sheet's
// clip; LayerPage.css), so it is never left faded.
const BUTTON_MARGIN_PX = 56

type OneSliderSectionProps = OneSliderSet & {
  /** Puts something around the large slider, by the setting it is for (a lock for one of them). */
  wrapSlider?: (item: string, slider: React.ReactElement) => React.ReactElement
}

type SectionValues = Record<string, number>

/** An orbit knob's readout: the orbit type's own when it has one (Golden's Arms reads as the arm count). */
const orbitValue = (item: string, value: number, orbitKind: number): string =>
  getOrbitType(orbitKind).knobs[item as OrbitKnob]?.format?.(value) ?? formatSliderValue(item, value)

/** A setting's name, which no preset changes (the orbit knobs are named by the orbit type, `orbitKind`). */
const nameOf = (section: OneSliderSet['section'], item: string, orbitKind: number): string => {
  const stored = (configDefaults[section] as unknown as Record<string, ConfigItem>)[item]
  if (!stored) return item
  return section === 'orbit' ? orbitKnobText(getOrbitType(orbitKind), item, stored).name : stored.name
}

export const OneSliderSection = ({ section, items, label, wrapSlider }: OneSliderSectionProps): React.ReactElement => {
  const { updateConfigItem } = useConfigContext()
  // The setting picked last time this section was shown, so reopening the menu lands back on it.
  const [picked, setPicked] = useState<string | null>(() => rememberedSliderItem(section))
  const selected = resolveOneSliderItem(items, picked)
  const pick = useCallback((item: string) => {
    rememberSliderItem(section, item)
    setPicked(item)
  }, [section])
  const rowRef = useRef<HTMLDivElement>(null)
  // A fade on each edge with more knobs past it, like the web UI's sideways rows.
  const fades = useScrollFades(rowRef)
  const firstRef = useRef(true)

  // Only the values the buttons show, so a slider elsewhere does not render this row again.
  const selectValues = useCallback((config: AppConfig): SectionValues => {
    const sectionItems = config[section] as unknown as Record<string, ConfigItem>
    return Object.fromEntries(items.map((item) => [item, Number(sectionItems[item]?.value ?? 0)]))
  }, [section, items])
  const values = useConfigSelector(selectValues, shallowEqual)
  const orbitKind = useConfigSelector((config) => config.orbit.kind.value)

  // The selected button is always fully in view; the row runs out under the sheet's right edge.
  useLayoutEffect(() => {
    const row = rowRef.current
    const button = row?.querySelector<HTMLElement>(`[data-one-slider-item="${selected}"]`)
    if (!row || !button) return
    const left = scrollLeftToShow({ scrollLeft: row.scrollLeft, viewWidth: row.clientWidth, left: button.offsetLeft, width: button.offsetWidth }, BUTTON_MARGIN_PX)
    // At once when the section opens on a remembered setting, smoothly after a pick.
    if (left !== row.scrollLeft) row.scrollTo({ left, behavior: firstRef.current ? 'auto' : 'smooth' })
    firstRef.current = false
  }, [selected])

  const slider = <ConfigSectionItems name={section} only={[selected]} onChange={updateConfigItem} />
  return (
    <div className='one-slider' data-one-slider={section}>
      <div
        ref={rowRef}
        className='one-slider__row'
        role='tablist'
        aria-label={label}
        data-fade-left={fades.left ? 'on' : 'off'}
        data-fade-right={fades.right ? 'on' : 'off'}
      >
        {items.map((item) => (
          <button
            key={item}
            type='button'
            role='tab'
            className='one-slider__button'
            aria-selected={item === selected}
            data-one-slider-item={item}
            onClick={() => pick(item)}
          >
            <span className='one-slider__name'>{nameOf(section, item, orbitKind)}</span>
            <span className='one-slider__value'>{section === 'orbit' ? orbitValue(item, values[item] ?? 0, orbitKind) : formatSliderValue(item, values[item] ?? 0)}</span>
          </button>
        ))}
      </div>
      <div className='sheet-slider' role='tabpanel'>
        {wrapSlider ? wrapSlider(selected, slider) : slider}
      </div>
    </div>
  )
}
