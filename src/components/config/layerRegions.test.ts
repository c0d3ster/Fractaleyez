import { describe, expect, it } from 'vitest'

import { LayerRegion, LayerType, LayersConfigSection, configDefaults } from '../../config/configDefaults'
import { removeFromStack } from '../../config/layerStack'
import { nextRegion, regionButtonLabel, regionClick, regionNotice, showsRegionButton, stackUsesRegion } from './layerRegions'

const plain = configDefaults.layers

const withRegion = (id: LayerType, region: LayerRegion): LayersConfigSection =>
  ({ ...plain, meta: { ...plain.meta, [id]: { ...plain.meta[id], region } } })

describe('region button', () => {
  it('cycles Everywhere, People, Background and back', () => {
    expect(nextRegion('everywhere')).toBe('people')
    expect(nextRegion('people')).toBe('background')
    expect(nextRegion('background')).toBe('everywhere')
  })

  it('names the layer and its region', () => {
    expect(regionButtonLabel('Fractal', 'everywhere')).toBe('Fractal region: Everywhere')
    expect(regionButtonLabel('Fractal', 'people')).toBe('Fractal region: People')
    expect(regionButtonLabel('Video', 'background')).toBe('Video region: Background')
  })

  it('starts a waiting region with the first click, without changing it', () => {
    expect(regionClick('people', 'waiting')).toEqual({ region: 'people', starts: true })
    expect(regionClick('everywhere', 'waiting')).toEqual({ region: 'people', starts: true })
    expect(regionClick('people', 'on')).toEqual({ region: 'background', starts: true })
  })

  it('tries again in place after a failure a retry may fix, and moves on after one it cannot', () => {
    expect(regionClick('background', 'failed', true)).toEqual({ region: 'background', starts: true })
    expect(regionClick('everywhere', 'failed', true)).toEqual({ region: 'people', starts: true })
    expect(regionClick('background', 'failed')).toEqual({ region: 'everywhere', starts: false })
    const failed = { phase: 'failed', percent: 0, message: 'The people model did not download', usesCamera: false } as const
    expect(regionNotice('people', { ...failed, canRetry: true })).toContain('Click to try again')
    expect(regionNotice('people', failed)).not.toContain('Click')
  })

  it('says a click is needed, how far the download is, and what failed, only on a layer with a region', () => {
    const state = { phase: 'waiting', percent: 40, message: null, usesCamera: false } as const
    expect(regionNotice('people', state)).toContain('Click to start')
    expect(regionNotice('people', { ...state, phase: 'downloading' })).toContain('40%')
    expect(regionNotice('background', { ...state, phase: 'failed', message: 'Camera access was blocked' })).toContain('Camera access was blocked')
    expect([regionNotice('people', { ...state, phase: 'on' }), regionNotice('everywhere', state)]).toEqual([null, null])
  })

  it('counts only the regions of layers in the stack', () => {
    expect(stackUsesRegion(plain)).toBe(false)
    expect(stackUsesRegion(withRegion('fractal', 'people'))).toBe(true)
    expect(stackUsesRegion(removeFromStack(withRegion('fractal', 'people'), 'fractal'))).toBe(false)
  })

  it('never shows with the flag off', () => {
    const used = withRegion('fractal', 'people')
    expect(showsRegionButton({ flagOn: false, camera: 'live', current: used, loaded: used })).toBe(false)
  })

  it('shows while the camera is starting or live', () => {
    const shown = (['idle', 'starting', 'live', 'error'] as const).filter((camera) => showsRegionButton({ flagOn: true, camera, current: plain, loaded: plain }))
    expect(shown).toEqual(['starting', 'live'])
  })

  it('shows with the camera off when a layer uses a region', () => {
    expect(showsRegionButton({ flagOn: true, camera: 'idle', current: withRegion('orbit', 'background'), loaded: plain })).toBe(true)
  })

  it('stays when a click takes the region of the loaded preset back to Everywhere', () => {
    expect(showsRegionButton({ flagOn: true, camera: 'idle', current: plain, loaded: withRegion('fractal', 'background') })).toBe(true)
  })

  it('stays up while a wanted camera is retried', () => {
    const layers = { ...plain }
    expect(showsRegionButton({ flagOn: true, camera: 'retrying', current: layers, loaded: layers })).toBe(true)
  })

  it('keeps the button after the viewer\'s own region is clicked away, until the next preset load', () => {
    const loaded = { ...plain }
    const shows = (current: LayersConfigSection, baseline = loaded): boolean => showsRegionButton({ flagOn: true, camera: 'idle', current, loaded: baseline })
    expect(shows(loaded)).toBe(false)
    expect(shows(withRegion('fractal', 'background'))).toBe(true)
    expect(shows(loaded)).toBe(true)
    const next = { ...plain }
    expect(shows(next, next)).toBe(false)
  })
})
