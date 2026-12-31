import { describe, expect, it, vi } from 'vitest'

import { configDefaults } from '../config/configDefaults'
import { addToStack, removeFromStack, setEnabledInStack } from '../config/layerStack'
import { LIVE_CLIP } from '../config/video.config'
import { clipEvent, itemEvent, layerEvents } from './configEvents'
import { TourEvents } from './tourEvents'

describe('TourEvents', () => {
  it('tells its listeners until they unsubscribe', () => {
    const events = new TourEvents()
    const listener = vi.fn()
    const stop = events.subscribe(listener)
    events.emit({ type: 'beat' })
    stop()
    events.emit({ type: 'beat' })
    expect(listener.mock.calls).toEqual([[{ type: 'beat' }]])
  })

  it('says nothing of a muted write, nested or failed, and hears the next one', () => {
    const events = new TourEvents()
    const listener = vi.fn()
    events.subscribe(listener)
    const write = (): void => events.emit({ type: 'pick', pick: 'shape' })
    events.mute(() => {
      events.mute(write)
      write()
    })
    expect(() => events.mute(() => { throw new Error('failed') })).toThrow('failed')
    expect(listener).not.toHaveBeenCalled()
    write()
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('itemEvent', () => {
  it('knows the Types, Morph, the orbit\'s knobs and the effect switches', () => {
    expect(itemEvent('fractal', 'family', 2)).toEqual({ type: 'pick', pick: 'fractalType' })
    // A named shape moves it as well, and says so itself.
    expect(itemEvent('fractal', 'tour', 40)).toEqual({ type: 'pick', pick: 'glide' })
    ;['a', 'b', 'c', 'd', 'e'].forEach((knob) => expect(itemEvent('orbit', knob, 3)).toEqual({ type: 'pick', pick: 'knob' }))
    expect(itemEvent('orbit', 'kind', 1)).toEqual({ type: 'pick', pick: 'orbitType' })
    expect(itemEvent('logo', 'type', 'zoom')).toEqual({ type: 'pick', pick: 'logoType' })
    expect(itemEvent('effects', 'glow', true)).toEqual({ type: 'effect', effect: 'glow', on: true })
    expect(itemEvent('effects', 'kaleidoscope', false)).toEqual({ type: 'effect', effect: 'kaleidoscope', on: false })
  })

  it('leaves the rest out', () => {
    expect(itemEvent('effects', 'kaleidoscopeCount', 6)).toBeNull()
    expect(itemEvent('user', 'speed', 3)).toBeNull()
    expect(itemEvent('fractal', 'lockLayout', true)).toBeNull()
    expect(itemEvent('particle', 'layers', 3)).toBeNull()
  })
})

describe('layerEvents', () => {
  const { layers } = configDefaults
  const off = setEnabledInStack(layers, 'orbit', false)

  it('says which layer was switched, however it was', () => {
    expect(layerEvents(layers, off)).toEqual([{ type: 'layer', layer: 'orbit', on: false }])
    expect(layerEvents(off, layers)).toEqual([{ type: 'layer', layer: 'orbit', on: true }])
    const without = removeFromStack(layers, 'orbit')
    expect(layerEvents(layers, without)).toEqual([{ type: 'layer', layer: 'orbit', on: false }])
    expect(layerEvents(without, addToStack(without, 'orbit') ?? without)).toEqual([{ type: 'layer', layer: 'orbit', on: true }])
  })

  it('says nothing of an opacity, or of a layer that was off leaving the stack', () => {
    const { fractal } = layers.meta
    const faint = { ...layers, meta: { ...layers.meta, fractal: { ...fractal, opacity: { ...fractal.opacity, value: 0.5 } } } }
    expect(layerEvents(layers, faint)).toEqual([])
    expect(layerEvents(off, removeFromStack(off, 'orbit'))).toEqual([])
  })
})

describe('clipEvent', () => {
  it('is the clips or the camera, whichever was left on', () => {
    expect(clipEvent(['a.mp4', 'b.mp4'])).toEqual({ type: 'pick', pick: 'clip' })
    expect(clipEvent([LIVE_CLIP])).toEqual({ type: 'pick', pick: 'camera' })
  })

  it('is nothing when the last one goes', () => {
    expect(clipEvent([])).toBeNull()
  })
})
