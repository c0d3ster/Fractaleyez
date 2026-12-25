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

  it('moves a layer on while regions run or are off', () => {
    expect(regionClick('everywhere', 'off')).toEqual({ region: 'people', starts: true })
    expect(regionClick('people', 'on')).toEqual({ region: 'background', starts: true })
  })

  it('tries again in place after a failure a retry may fix, and moves on after one it cannot', () => {
    expect(regionClick('background', 'failed', true)).toEqual({ region: 'background', starts: true })
    expect(regionClick('everywhere', 'failed', true)).toEqual({ region: 'people', starts: true })
    expect(regionClick('background', 'failed')).toEqual({ region: 'everywhere', starts: false })
    const failed = { phase: 'failed', percent: 0, message: 'The people model did not download', usesCamera: false } as const
    expect(regionNotice('people', { ...failed, canRetry: true }, true)).toContain('Click to try again')
    expect(regionNotice('people', failed, true)).not.toContain('Click')
  })

  it('says how far the download is and what failed, only on a layer with a region', () => {
    const state = { phase: 'downloading', percent: 40, message: null, usesCamera: false } as const
    expect(regionNotice('people', state, true)).toContain('40%')
    expect(regionNotice('background', { ...state, phase: 'failed', message: 'Camera access was blocked' }, true)).toContain('Camera access was blocked')
    expect([regionNotice('people', { ...state, phase: 'on' }, true), regionNotice('everywhere', state, true)]).toEqual([null, null])
  })

  it('counts only the regions of layers in the stack', () => {
    expect(stackUsesRegion(plain)).toBe(false)
    expect(stackUsesRegion(withRegion('fractal', 'people'))).toBe(true)
    expect(stackUsesRegion(removeFromStack(withRegion('fractal', 'people'), 'fractal'))).toBe(false)
  })

  it('shows with the flag off only for a preset that uses a region', () => {
    const used = withRegion('fractal', 'people')
    expect(showsRegionButton({ flagOn: false, isVideoOn: true, current: plain, loaded: plain })).toBe(false)
    expect(showsRegionButton({ flagOn: false, isVideoOn: false, current: used, loaded: used })).toBe(true)
  })

  it('shows whenever Video is on, on a clip as well as the camera', () => {
    expect([true, false].map((isVideoOn) => showsRegionButton({ flagOn: true, isVideoOn, current: plain, loaded: plain }))).toEqual([true, false])
  })

  it('says why a region has nobody to show with Video off', () => {
    const off = { phase: 'off', percent: 0, message: null, usesCamera: false } as const
    expect([regionNotice('people', off, false), regionNotice('everywhere', off, false), regionNotice('people', off, true)]).toEqual([expect.stringContaining('off'), null, null])
  })

  it('shows with Video off when a layer uses a region', () => {
    expect(showsRegionButton({ flagOn: true, isVideoOn: false, current: withRegion('orbit', 'background'), loaded: plain })).toBe(true)
  })

  it('stays when a click takes the region of the loaded preset back to Everywhere', () => {
    expect(showsRegionButton({ flagOn: true, isVideoOn: false, current: plain, loaded: withRegion('fractal', 'background') })).toBe(true)
  })

  it('keeps the button after the viewer\'s own region is clicked away, until the next preset load', () => {
    const loaded = { ...plain }
    const shows = (current: LayersConfigSection, baseline = loaded): boolean => showsRegionButton({ flagOn: true, isVideoOn: false, current, loaded: baseline })
    expect(shows(loaded)).toBe(false)
    expect(shows(withRegion('fractal', 'background'))).toBe(true)
    expect(shows(loaded)).toBe(true)
    const next = { ...plain }
    expect(shows(next, next)).toBe(false)
  })
})
