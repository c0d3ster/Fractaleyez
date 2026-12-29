import { describe, expect, it } from 'vitest'

import { hintOf, placeOf, trailOf } from './tourPlaces'
import { TOUR_STEPS, type TourShell, type TourStep, type TourStepId } from './tourSteps'
import type { TourPick } from './tourEvents'

const stepOf = (id: TourStepId): TourStep => {
  const step = TOUR_STEPS.find((each) => each.id === id)
  if (!step) throw new Error(id)
  return step
}
const on = (): boolean => true
const off = (): boolean => false
const picked = (...picks: TourPick[]): ReadonlySet<TourPick> => new Set(picks)

describe('placeOf', () => {
  it.each([
    ['fractal', 'types-fractal', 'fractalType', 'shapes'],
    ['orbit', 'types-orbit', 'orbitType', 'sprites'],
  ] as const)('%s: the Types, then what comes after a Type', (id, first, pick, second) => {
    expect(placeOf(stepOf(id), picked(), on)?.target).toBe(first)
    expect(placeOf(stepOf(id), picked(pick), on)?.target).toBe(second)
  })

  it('goes straight to the second while the Types are not released', () => {
    expect(placeOf(stepOf('fractal'), picked(), off)?.target).toBe('shapes')
    expect(placeOf(stepOf('orbit'), picked(), off)?.target).toBe('sprites')
  })

  it('stays at the only place of the logo and the video, and has none for the sound', () => {
    expect(placeOf(stepOf('logo'), picked('logo'), on)?.target).toBe('logo-images')
    expect(placeOf(stepOf('video'), picked('camera'), on)?.target).toBe('clips')
    expect(placeOf(stepOf('sound'), picked(), on)).toBeNull()
  })
})

describe('trailOf', () => {
  const trail = (id: TourStepId, shell: TourShell, isLayerOn = true, ...picks: TourPick[]): string[] => {
    const step = stepOf(id)
    const place = placeOf(step, picked(...picks), on)
    if (!step.layer || !place) throw new Error(id)
    return trailOf({ layer: step.layer, place, shell, isLayerOn })
  }

  it('leads back through the sidebar', () => {
    expect(trail('fractal', 'sidebar')).toEqual(['types-fractal', 'section-fractal', 'sidebar-tab'])
    expect(trail('orbit', 'sidebar', true, 'orbitType')).toEqual(['sprites', 'tab-orbit-sprites', 'section-orbit', 'sidebar-tab'])
  })

  it('leads back through the menu sheet to the dock', () => {
    expect(trail('fractal', 'sheet')).toEqual(['types-fractal', 'tab-fractal-type', 'section-fractal', 'layer-fractal', 'menu-layers', 'dock-fractal'])
    expect(trail('fractal', 'sheet', true, 'fractalType').slice(0, 2)).toEqual(['shapes', 'tab-fractal-shape'])
    expect(trail('orbit', 'sheet', true, 'orbitType').slice(0, 2)).toEqual(['sprites', 'tab-orbit-sprites'])
    expect(trail('logo', 'sheet').slice(0, 2)).toEqual(['logo-images', 'tab-logo-image'])
    expect(trail('video', 'sheet').slice(0, 2)).toEqual(['clips', 'tab-video-clips'])
  })

  it('starts with the layer\'s switch while it is off', () => {
    expect(trail('orbit', 'sidebar', false)[0]).toBe('switch-orbit')
    expect(trail('video', 'sheet', false)[0]).toBe('switch-video')
  })
})

describe('hintOf', () => {
  const step = stepOf('fractal')

  it('says how to turn the layer on', () => {
    expect(hintOf({ step, shell: 'sidebar', isLayerOn: false, found: 'switch-fractal' })).toBe('Press A, or click its icon, to turn Fractal on.')
    expect(hintOf({ step, shell: 'sheet', isLayerOn: false, found: 'switch-fractal' })).toContain('Tap its icon')
  })

  it('says the way back from a closed menu, or from elsewhere in it', () => {
    expect(hintOf({ step, shell: 'sidebar', isLayerOn: true, found: 'sidebar-tab' })).toContain('Open the Menu')
    expect(hintOf({ step, shell: 'sheet', isLayerOn: true, found: 'dock-fractal' })).toContain('Press and hold')
    expect(hintOf({ step, shell: 'sheet', isLayerOn: true, found: 'menu-layers' })).toBe('This step is under Fractal.')
  })

  it('leaves it at the step\'s own at the control', () => {
    expect(hintOf({ step, shell: 'sheet', isLayerOn: true, found: 'types-fractal' })).toBeUndefined()
    expect(hintOf({ step: stepOf('logo'), shell: 'sidebar', isLayerOn: true, found: 'logo-images' })).toBe('Upload your own under Yours.')
  })
})
