import { describe, expect, it } from 'vitest'

import { configDefaults, type LayerType } from '../config/configDefaults'
import { setEnabledInStack } from '../config/layerStack'
import type { TourSnapshot } from './tourController'
import { countOf, frontLayerOf, hintOf, isTaskDone, menuHintOf, menuTrailOf, offLineOf, partOf, textOf, trailOf, wantedBeat } from './tourPlaces'
import { type MenuInput, NO_PROGRESS, type StepMenu, type StepPart, type StepProgress, TOUR_STEPS, type TourShell, type TourStep, type TourStepId, withEvent, withFlags } from './tourSteps'
import type { TourEvent, TourPick } from './tourEvents'

const stepOf = (id: TourStepId, steps: readonly TourStep[] = TOUR_STEPS): TourStep => {
  const step = steps.find((each) => each.id === id)
  if (!step) throw new Error(id)
  return step
}
const after = (...events: TourEvent[]): StepProgress => events.reduce(withEvent, NO_PROGRESS)
const picked = (...picks: TourPick[]): StepProgress => after(...picks.map((pick): TourEvent => ({ type: 'pick', pick })))

type At = Pick<TourSnapshot, 'step' | 'beat' | 'progress' | 'isStepDone'>
/** A step with its layer on, as far as `progress` got it. */
const at = (id: TourStepId, beat: number, progress: StepProgress = NO_PROGRESS): At => {
  const step = stepOf(id)
  return { step, beat, progress, isStepDone: step.isDone?.({ ...progress, mic: null, isLayerOn: () => true }) ?? false }
}
const SOMEBODY = { hasPeople: true }
const NOBODY = { hasPeople: false }

describe('wantedBeat', () => {
  it('fractal: a Type, a shape, then the extra, where it stays', () => {
    expect(wantedBeat(at('fractal', 0), NOBODY)).toBe(0)
    expect(wantedBeat(at('fractal', 0, picked('fractalType')), NOBODY)).toBe(1)
    expect(wantedBeat(at('fractal', 1, picked('fractalType', 'shape')), NOBODY)).toBe(2)
    expect(wantedBeat(at('fractal', 2, picked('fractalType', 'shape', 'glide')), NOBODY)).toBe(2)
  })

  it('orbit: a Type, then a knob, where it stays', () => {
    expect(wantedBeat(at('orbit', 0), NOBODY)).toBe(0)
    expect(wantedBeat(at('orbit', 0, picked('orbitType')), NOBODY)).toBe(1)
    expect(wantedBeat(at('orbit', 1, picked('orbitType', 'knob')), NOBODY)).toBe(1)
  })

  it('logo: a picture, then a Type, where it stays', () => {
    expect(wantedBeat(at('logo', 0), NOBODY)).toBe(0)
    expect(wantedBeat(at('logo', 0, picked('logo')), NOBODY)).toBe(1)
    expect(wantedBeat(at('logo', 1, picked('logo', 'logoType')), NOBODY)).toBe(1)
  })

  it('goes straight to the extra when the task was done out of order', () => {
    expect(wantedBeat(at('fractal', 0, picked('shape')), NOBODY)).toBe(2)
  })

  it('has no extra to offer for what the visitor did already', () => {
    expect(wantedBeat(at('fractal', 1, picked('fractalType', 'glide')), NOBODY)).toBe(1)
  })

  it('stays at the last part while the task isn\'t done, with the layer off', () => {
    expect(wantedBeat({ ...at('fractal', 1, picked('fractalType', 'shape')), isStepDone: false }, NOBODY)).toBe(1)
  })

  it('offers the people only with somebody in the Video, and takes that back when they are gone', () => {
    // Nobody yet: the clip is still loading.
    expect(wantedBeat(at('video', 0), NOBODY)).toBe(0)
    expect(wantedBeat(at('video', 0), SOMEBODY)).toBe(0)
    expect(wantedBeat(at('video', 0, picked('region')), SOMEBODY)).toBe(1)
    expect(wantedBeat(at('video', 0, picked('clip')), NOBODY)).toBe(1)
    expect(wantedBeat(at('video', 1, picked('region', 'clip')), NOBODY)).toBe(1)
  })

  it('effects: two of them before the palettes, whatever comes first', () => {
    const one = after({ type: 'effect', effect: 'glow', on: true })
    expect(wantedBeat(at('effects', 0, one), NOBODY)).toBe(0)
    expect(wantedBeat(at('effects', 0, withEvent(one, { type: 'pick', pick: 'palette' })), NOBODY)).toBe(0)
    expect(wantedBeat(at('effects', 0, withEvent(one, { type: 'effect', effect: 'cyclone', on: true })), NOBODY)).toBe(1)
  })

  it('leaves the lines that are only read to Next', () => {
    expect([0, 1, 2].map((beat) => wantedBeat(at('layers', beat), NOBODY))).toEqual([0, 1, 2])
  })
})

describe('isTaskDone', () => {
  it('is so with the task done, not while the extra is up, and again after it', () => {
    expect(isTaskDone(at('fractal', 1, picked('fractalType')))).toBe(false)
    expect(isTaskDone(at('fractal', 1, picked('fractalType', 'shape')))).toBe(true)
    expect(isTaskDone(at('fractal', 2, picked('fractalType', 'shape')))).toBe(false)
    expect(isTaskDone(at('fractal', 2, picked('fractalType', 'shape', 'glide')))).toBe(true)
  })
})

describe('countOf', () => {
  it('counts every part, the extra as well, but only one that is on offer', () => {
    expect(countOf(at('fractal', 1), NOBODY)).toEqual({ number: 2, total: 3 })
    expect(countOf(at('layers', 2), NOBODY)).toEqual({ number: 3, total: 3 })
    expect(countOf(at('video', 0), SOMEBODY)).toEqual({ number: 1, total: 2 })
    expect(countOf(at('video', 1), NOBODY)).toBeUndefined()
    // Up while it is being taken back.
    expect(countOf(at('video', 0), NOBODY)).toEqual({ number: 1, total: 2 })
    expect(countOf(at('steering', 0), NOBODY)).toBeUndefined()
  })
})

describe('withFlags', () => {
  it('leaves out what isn\'t released, and starts at what is left', () => {
    const steps = withFlags(TOUR_STEPS, () => false)
    expect(stepOf('fractal', steps).parts.map(({ target }) => target)).toEqual(['shapes', 'morph'])
    expect(stepOf('orbit', steps).parts.map(({ target }) => target)).toEqual(['knobs'])
    expect(stepOf('video', steps).parts.map(({ target }) => target)).toEqual(['clips'])
    expect(withFlags(TOUR_STEPS, () => true)).toEqual(TOUR_STEPS)
  })

  it('doesn\'t send anybody to a People tab that isn\'t there', () => {
    const { parts } = stepOf('video', withFlags(TOUR_STEPS, (flag) => flag !== 'peopleEffects'))
    expect(parts[0]).toMatchObject({ target: 'region-video', hint: undefined })
  })
})

describe('textOf', () => {
  it('has the phone\'s own words where they differ', () => {
    const { parts: [effects] } = stepOf('effects')
    expect(textOf({ part: effects, isPhone: false, isLogoOn: true }).line).toContain('Hover one to see')
    expect(textOf({ part: effects, isPhone: true, isLogoOn: true }).line).toContain('Tap one')
    const { parts: [steering] } = stepOf('steering')
    expect(textOf({ part: steering, isPhone: true, isLogoOn: false })).toEqual({
      line: 'Now you steer. Go where your eye wants to go.',
      hint: 'Tap or drag to steer. Drag two fingers for speed, pinch to zoom.',
    })
  })

  it('mentions the logo only while it is there to drag', () => {
    const { parts: [part] } = stepOf('steering')
    ;[true, false].forEach((isPhone) => {
      expect(textOf({ part, isPhone, isLogoOn: true }).hint).toMatch(/zoom\. You can drag the logo too\.$/)
      expect(textOf({ part, isPhone, isLogoOn: false }).hint).not.toContain('logo')
    })
  })

  it('never says to hear what is there to read', () => {
    const lines = TOUR_STEPS.flatMap(({ parts }) => parts.map(({ line }) => line))
    expect(lines.filter((line) => /hover.*hear/i.test(line))).toEqual([])
  })
})

describe('trailOf', () => {
  const trail = (id: TourStepId, shell: TourShell, isLayerOn = true, beat = 0): string[] => {
    const { layer } = stepOf(id)
    if (!layer) throw new Error(id)
    return trailOf({ layer, part: partOf(at(id, beat)), shell, isLayerOn })
  }

  it('leads back through the sidebar', () => {
    expect(trail('fractal', 'sidebar')).toEqual(['types-fractal', 'section-fractal', 'sidebar-tab'])
    expect(trail('orbit', 'sidebar', true, 1)).toEqual(['knobs', 'tab-orbit-shape', 'section-orbit', 'sidebar-tab'])
    expect(trail('video', 'sidebar')).toEqual(['region-video', 'section-video', 'sidebar-tab'])
  })

  it('leads back through the menu sheet to the dock', () => {
    expect(trail('fractal', 'sheet')).toEqual(['types-fractal', 'tab-fractal-type', 'section-fractal', 'layer-fractal', 'menu-layers', 'dock-fractal'])
    expect(trail('fractal', 'sheet', true, 1).slice(0, 2)).toEqual(['shapes', 'tab-fractal-shape'])
    expect(trail('orbit', 'sheet', true, 1).slice(0, 2)).toEqual(['knobs', 'tab-orbit-shape'])
    expect(trail('logo', 'sheet').slice(0, 2)).toEqual(['logo-images', 'tab-logo-image'])
    expect(trail('video', 'sheet', true, 1).slice(0, 2)).toEqual(['clips', 'tab-video-clips'])
  })

  it('starts with the layer\'s switch while it is off', () => {
    expect(trail('orbit', 'sidebar', false)[0]).toBe('switch-orbit')
    expect(trail('video', 'sheet', false)[0]).toBe('switch-video')
  })
})

describe('hintOf', () => {
  const step = { layer: 'fractal', part: partOf(at('fractal', 0)), hint: undefined } as const

  it('says how to turn the layer on', () => {
    expect(hintOf({ ...step, shell: 'sidebar', isLayerOn: false, found: 'switch-fractal' })).toBe('Press A, or click its icon, to turn it on.')
    expect(offLineOf('fractal')).toBe('First, turn Fractal on.')
    expect(hintOf({ ...step, shell: 'sheet', isLayerOn: false, found: 'switch-fractal' })).toContain('Tap its icon')
  })

  it('says the way back from a closed menu, or from elsewhere in it', () => {
    expect(hintOf({ ...step, shell: 'sidebar', isLayerOn: true, found: 'sidebar-tab' })).toContain('Open the Menu')
    expect(hintOf({ ...step, shell: 'sheet', isLayerOn: true, found: 'dock-fractal' })).toContain('Press and hold')
    expect(hintOf({ ...step, shell: 'sheet', isLayerOn: true, found: 'menu-layers' })).toBe('It\'s under Fractal.')
  })

  it('names the tab the control is under', () => {
    const shape: StepPart = partOf(at('fractal', 1))
    expect(hintOf({ ...step, part: shape, shell: 'sheet', isLayerOn: true, found: 'tab-fractal-shape' })).toBe('It\'s under Shape.')
    expect(hintOf({ ...step, part: shape, shell: 'sheet', isLayerOn: true, found: 'shapes' })).toBeUndefined()
  })

  it('leaves it at the step\'s own at the control', () => {
    expect(hintOf({ ...step, shell: 'sheet', isLayerOn: true, found: 'types-fractal' })).toBeUndefined()
    const { parts: [part] } = stepOf('logo')
    expect(hintOf({ layer: 'logo', part, hint: part.hint, shell: 'sidebar', isLayerOn: true, found: 'logo-images' })).toBe('Upload your own under Yours.')
  })
})

describe('the steps elsewhere in the menu', () => {
  const menuOf = (id: TourStepId, input: Partial<MenuInput>): StepMenu => {
    const menu = stepOf(id).menu?.({ shell: 'sidebar', beat: 0, frontLayer: 'orbit', ...input })
    if (!menu) throw new Error(id)
    return menu
  }

  it('layers: the list on desktop; on a phone the Layers tab, then the front layer\'s page for its blend, then the dock', () => {
    const pages = (shell: TourShell, frontLayer: LayerType | null = 'orbit'): (string | undefined)[] => [0, 1, 2].map((beat) => menuOf('layers', { shell, beat, frontLayer }).page)
    expect(pages('sidebar')).toEqual(['layers', 'layers', 'layers'])
    expect(pages('sheet')).toEqual(['layers', 'orbit', undefined])
    expect(pages('sheet', null)).toEqual(['layers', 'layers', undefined])
    expect(menuOf('layers', { shell: 'sheet', beat: 1 }).target).toBe('blend-orbit')
  })

  it('effects: the effects, then the palettes', () => {
    expect(menuOf('effects', { shell: 'sidebar' })).toMatchObject({ page: 'effects', target: 'effects' })
    expect(menuOf('effects', { shell: 'sheet' })).toMatchObject({ target: 'dock-effects' })
    expect(menuOf('effects', { shell: 'sidebar', beat: 1 })).toMatchObject({ page: 'color', target: 'palettes' })
    expect(menuOf('effects', { shell: 'sheet', beat: 1 })).toMatchObject({ page: 'color', target: 'palettes' })
  })

  describe('on a phone\'s dock, with the sheet closed so the visual shows', () => {
    const onDock = [['layers', 2, 'dock-layers', 'layers'], ['effects', 0, 'dock-effects', 'effects']] as const

    it.each(onDock)('%s, part %i', (id, beat, dock, inSheet) => {
      const menu = menuOf(id, { shell: 'sheet', beat })
      expect(menu).toMatchObject({ target: dock, closesSheet: true })
      expect(menu.page).toBeUndefined()
      // The sheet's own controls do the same for a visitor who opened it, and its tabs lead back to them.
      expect(menuTrailOf(menu).slice(0, 2)).toEqual([dock, inSheet])
      expect(menuTrailOf(menu)).toContain('menu-layers')
      expect(menuHintOf(menu, 'own', dock)).toBe('own')
      expect(menuHintOf(menu, 'own', inSheet)).toBe('own')
      expect(menuHintOf(menu, 'own', 'menu-layers')).toBe(`It's under ${stepOf(id).name}.`)
    })

    it('is only those parts, and never on desktop', () => {
      const closing = TOUR_STEPS.flatMap(({ id, parts, menu }) => parts.flatMap((_, beat) => (['sheet', 'sidebar'] as const)
        .filter((shell) => menu?.({ shell, beat, frontLayer: 'orbit' })?.closesSheet === true)
        .map((shell) => `${id} ${beat} ${shell}`)))
      expect(closing).toEqual(['layers 2 sheet', 'effects 0 sheet'])
    })

    it('says how to switch a layer there', () => {
      const part = stepOf('layers').parts[2]
      if (!part) throw new Error('layers')
      expect(textOf({ part, isPhone: true, isLogoOn: false }).hint).toBe('Tap a layer\'s icon to turn it on or off.')
      expect(textOf({ part, isPhone: false, isLogoOn: false }).hint).toBeUndefined()
    })
  })

  it('points at the control, then along the way back', () => {
    expect(menuTrailOf(menuOf('layers', { shell: 'sheet' }))).toEqual(['layers', 'menu-layers', 'dock-menu'])
  })

  it('says the way back', () => {
    const menu = menuOf('layers', { shell: 'sheet' })
    expect(menuHintOf(menu, undefined, 'dock-menu')).toBe('Open the Menu to go on. This step is under Layers.')
    expect(menuHintOf(menu, undefined, 'menu-layers')).toBe('It\'s under Layers.')
    expect(menuHintOf(menu, 'own', 'layers')).toBe('own')
    expect(menuHintOf(menu, undefined, null)).toBeUndefined()
  })

  it('steering: the camera pad on desktop, and nothing over a phone\'s visual', () => {
    expect(menuOf('steering', { shell: 'sidebar' })).toMatchObject({ page: 'user', target: 'camera-pad' })
    expect(stepOf('steering').menu?.({ shell: 'sheet', beat: 0, frontLayer: 'orbit' })).toBeNull()
  })
})

describe('frontLayerOf', () => {
  const only = (...shown: LayerType[]): typeof configDefaults.layers =>
    configDefaults.layers.order.reduce((layers, id) => setEnabledInStack(layers, id, shown.some((layer) => layer === id)), configDefaults.layers)

  it('is the front one that is on, else the front one, else none', () => {
    const { order } = configDefaults.layers
    expect(frontLayerOf(only('video'))).toBe('video')
    expect(frontLayerOf(only())).toBe(order[order.length - 1])
    expect(frontLayerOf({ ...configDefaults.layers, order: [] })).toBeNull()
  })
})

describe('a layer that is not in the stack', () => {
  const part = partOf(at('fractal', 0))

  it.each(['sidebar', 'sheet'] as const)('leads to the list of layers (%s)', (shell) => {
    const trail = trailOf({ layer: 'fractal', part, shell, isLayerOn: false, isInStack: false })
    expect(trail).toContain('layers')
    expect(trail.indexOf('layers')).toBeLessThan(trail.indexOf(shell === 'sidebar' ? 'sidebar-tab' : 'menu-layers'))
  })

  it('is added there, not switched on by an icon', () => {
    const input = { layer: 'fractal', part, hint: undefined, isLayerOn: false, isInStack: false, found: 'layers' } as const
    expect(hintOf({ ...input, shell: 'sidebar' })).toBe('Press A, or use + Add layer, to turn Fractal on.')
    expect(hintOf({ ...input, shell: 'sheet' })).toBe('Tap + Add layer to bring Fractal in.')
  })
})
