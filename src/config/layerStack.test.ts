import { describe, expect, it } from 'vitest'

import { AppConfig, LayersConfigSection, configDefaults } from './configDefaults'
import { addToStack, isLayerOn, isTypeOn, moveInStack, removeFromStack, setEnabledInStack } from './layerStack'
import { readPreset } from './loadedPreset'

const layersOf = (order: LayersConfigSection['order']): LayersConfigSection => {
  const layers = structuredClone(configDefaults.layers)
  return configDefaults.layers.order.reduce((acc, id) => (order.includes(id) ? acc : removeFromStack(acc, id)), { ...layers, order: [...order, ...layers.order.filter((id) => !order.includes(id))] })
}

const add = (config: AppConfig, type: 'logo' | 'fractal'): AppConfig => {
  const layers = addToStack(config.layers, type)
  if (!layers) throw new Error(`${type} is already in the stack`)
  return { ...config, layers }
}

describe('addToStack', () => {
  it('puts the layer at the front, on', () => {
    const layers = addToStack(layersOf(['orbit', 'logo']), 'video')
    expect(layers?.order).toEqual(['orbit', 'logo', 'video'])
    expect(layers && isLayerOn(layers, 'video')).toBe(true)
  })

  it('refuses a type already in the stack, on or off', () => {
    const layers = layersOf(['orbit', 'logo'])
    expect(addToStack(layers, 'logo')).toBeNull()
    expect(addToStack(setEnabledInStack(layers, 'logo', false), 'logo')).toBeNull()
  })

  it('counts a second instance as its type', () => {
    expect(addToStack({ ...layersOf(['orbit']), order: ['orbit', 'logo-2'] }, 'logo')).toBeNull()
  })
})

describe('removing a layer and adding it again', () => {
  const tuned = structuredClone(configDefaults)
  tuned.logo.size.value = 1.7
  tuned.layers.meta.logo.opacity.value = 0.4
  tuned.layers.meta.logo.blendMode = 'difference'
  const removed: AppConfig = { ...tuned, layers: removeFromStack(tuned.layers, 'logo') }

  it('takes it out of the stack and switches it off', () => {
    expect(removed.layers.order).toEqual(['video', 'fractal', 'orbit'])
    expect(isLayerOn(removed.layers, 'logo')).toBe(false)
  })

  it('restores its values, opacity and blend mode', () => {
    const back = add(removed, 'logo')
    expect(back.logo).toEqual(tuned.logo)
    expect(back.layers).toEqual(tuned.layers)
  })

  it('restores them after a preset without the layer was loaded in between', () => {
    const { config } = readPreset({ orbit: {} }, removed)
    expect(config.layers.order).toEqual(['orbit'])
    const back = add(config, 'logo')
    expect(back.logo.size.value).toBe(1.7)
    expect(back.layers.meta.logo).toEqual(tuned.layers.meta.logo)
  })

  it('adds a layer never tuned with its defaults', () => {
    const { config } = readPreset({ orbit: {} }, configDefaults)
    const back = add(config, 'fractal')
    expect(back.fractal).toEqual(configDefaults.fractal)
    expect(back.layers.meta.fractal).toEqual(configDefaults.layers.meta.fractal)
  })
})

describe('setEnabledInStack', () => {
  it('leaves an off layer where it is', () => {
    const layers = setEnabledInStack(layersOf(['logo', 'orbit', 'fractal']), 'orbit', false)
    expect(layers.order).toEqual(['logo', 'orbit', 'fractal'])
    expect(isTypeOn(layers, 'orbit')).toBe(false)
  })

  it('brings in a layer that is not in the stack at its default slot', () => {
    expect(setEnabledInStack(layersOf(['orbit', 'logo']), 'fractal', true).order).toEqual(['fractal', 'orbit', 'logo'])
    expect(setEnabledInStack(layersOf(['logo', 'fractal']), 'orbit', true).order).toEqual(['logo', 'orbit', 'fractal'])
  })

  it('changes nothing when it switches off a layer that is not in the stack', () => {
    const layers = layersOf(['orbit'])
    expect(setEnabledInStack(layers, 'logo', false)).toBe(layers)
  })
})

describe('moveInStack', () => {
  it('moves a layer and holds it inside the stack', () => {
    const layers = layersOf(['video', 'orbit', 'logo'])
    expect(moveInStack(layers, 'video', 1).order).toEqual(['orbit', 'video', 'logo'])
    expect(moveInStack(layers, 'video', 9).order).toEqual(['orbit', 'logo', 'video'])
    expect(moveInStack(layers, 'fractal', 0)).toBe(layers)
  })
})
