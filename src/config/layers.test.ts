import { describe, expect, it } from 'vitest'

import { configDefaults } from './configDefaults'
import { DEFAULT_LAYER_ORDER, LAYER_GROUP_COLUMNS, LAYER_GROUPS, LAYER_REGISTRY, layerType } from './layers'
import { layerConfig } from './layers.config'

describe('layer registry', () => {
  it('has every type in the default order, with its section in the defaults', () => {
    expect([...DEFAULT_LAYER_ORDER].sort()).toEqual(Object.keys(LAYER_REGISTRY).sort())
    Object.values(LAYER_REGISTRY).forEach(({ popupColumn }) => popupColumn.forEach((section) => expect(configDefaults[section]).toBeDefined()))
  })

  it('fits one layer of every type in the composite shader', () => {
    expect(layerConfig.COMPOSITE_SLOTS).toBeGreaterThanOrEqual(Object.keys(LAYER_REGISTRY).length)
  })
})

describe('layer groups', () => {
  it('lists every type once, under its category, with no empty category', () => {
    expect(LAYER_GROUPS.flatMap(({ layers }) => layers.map(({ key }) => key)).sort()).toEqual(Object.keys(LAYER_REGISTRY).sort())
    LAYER_GROUPS.forEach(({ category, layers }) => {
      expect(layers.length).toBeGreaterThan(0)
      layers.forEach((layer) => expect(layer.category).toBe(category))
    })
  })
})

describe('layer group columns', () => {
  it('splits the groups into two columns, each group once and in order', () => {
    expect(LAYER_GROUP_COLUMNS).toHaveLength(2)
    expect(LAYER_GROUP_COLUMNS.flat()).toEqual(LAYER_GROUPS)
  })
})

describe('layerType', () => {
  it('reads the type of a first layer and of a later one', () => {
    expect(layerType('orbit')).toBe('orbit')
    expect(layerType('orbit-2')).toBe('orbit')
    expect(layerType('logo-12')).toBe('logo')
  })
})
