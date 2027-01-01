import { describe, expect, it } from 'vitest'

import { type AppConfig, configDefaults, type LayerType } from '../config/configDefaults'
import { ALL_EFFECT_KEYS } from '../config/effects'
import { isTypeOn, setEnabledInStack } from '../config/layerStack'
import { readPreset } from '../config/loadedPreset'
import { toStoredConfig } from '../config/storedConfig'
import { userConfig } from '../config/user.config'
import { PERSON_CLIP } from '../config/video.config'
import { DIMMED, TourDimming } from './tourDimming'
import { TourController } from './tourController'
import { type TourEvent, TourEvents } from './tourEvents'
import { lookBack, TourLayers } from './tourLayers'
import { TOUR_STEPS, type TourStepId } from './tourSteps'

const TYPES: readonly LayerType[] = ['fractal', 'orbit', 'logo', 'video']

const fresh = (): AppConfig => structuredClone(configDefaults)

/** A tour over a config of its own, wired as in the app. */
const setup = ({ isSignedIn = false, isPhone = false, config = fresh() }: { isSignedIn?: boolean; isPhone?: boolean; config?: AppConfig } = {}) => {
  let live = config
  let held: (() => void)[] | null = null
  let beforePreview = config
  const events = new TourEvents()
  const heard: TourEvent[] = []
  events.subscribe((event) => heard.push(event))
  const dimming = new TourDimming()
  const tour = new TourController({ storage: null, isLayerOn: (layer) => isTypeOn(live.layers, layer) })
  const set = (layer: LayerType, on: boolean): void => {
    live = { ...live, layers: setEnabledInStack(live.layers, layer, on) }
    events.emit({ type: 'layer', layer, on })
  }
  const layers = new TourLayers<AppConfig>({
    getLayers: () => live.layers,
    setLayerEnabled: (id, on) => set(id as LayerType, on),
    saveLook: () => (isSignedIn ? live : null),
    restoreLook: (look) => { live = look },
    turnsLayersOn: () => isPhone,
    afterPreview: (then) => (held ? held.push(then) : then()),
    clearEffects: () => {
      ALL_EFFECT_KEYS.forEach((effect) => {
        live = { ...live, effects: { ...live.effects, [effect]: { ...live.effects[effect], value: false } } }
        events.emit({ type: 'effect', effect, on: false })
      })
    },
    calmEffects: () => {
      ALL_EFFECT_KEYS.forEach((effect) => {
        live = { ...live, effects: { ...live.effects, [effect]: { ...live.effects[effect], value: effect === 'wobWob' } } }
      })
    },
    showPerson: () => {
      live = { ...live, video: { ...live.video, clips: [PERSON_CLIP] } }
      events.emit({ type: 'pick', pick: 'clip' })
    },
    raiseSway: () => {
      live = { ...live, user: { ...live.user, sway: { ...live.user.sway, value: live.user.sway.max } } }
      events.emit({ type: 'steer', input: 'pad' })
    },
  }, dimming, events)
  tour.subscribe(() => layers.follow(tour.getSnapshot()))
  return {
    tour,
    heard,
    set,
    load: (next: AppConfig): void => { live = next },
    startPreview: (look: AppConfig): void => {
      beforePreview = live
      live = look
      held = []
    },
    endPreview: (): void => {
      live = beforePreview
      const waiting = held ?? []
      held = null
      waiting.forEach((then) => then())
    },
    getConfig: (): AppConfig => live,
    on: (): LayerType[] => TYPES.filter((layer) => isTypeOn(live.layers, layer)),
    goTo: (id: TourStepId): void => { while (tour.getSnapshot().step.id !== id) tour.next() },
    /** What each layer that is on is multiplied by in the picture. */
    dims: (): Partial<Record<LayerType, number>> => {
      const drawn = dimming.apply(live.layers)
      return Object.fromEntries(TYPES.filter((layer) => isTypeOn(live.layers, layer))
        .map((layer) => [layer, drawn[layer].opacity.value / live.layers.meta[layer].opacity.value]))
    },
  }
}

describe('the tour\'s layers', () => {
  it('starts with the logo alone, without passing for the visitor', () => {
    const { tour, on, heard } = setup()
    tour.restart()
    expect(on()).toEqual(['logo'])
    expect(heard).toEqual([])
  })

  it('turns Sway all the way up as it starts, in the look itself, without passing for the visitor', () => {
    const { tour, getConfig, goTo, heard } = setup()
    const swayOf = (): number => getConfig().user.sway.value
    expect(swayOf()).toBeLessThan(userConfig.sway_MAX)
    tour.restart()
    goTo('save')
    expect(swayOf()).toBe(userConfig.sway_MAX)
    expect(heard).toEqual([])
    tour.next()
    expect(swayOf()).toBe(userConfig.sway_MAX)
    expect(toStoredConfig(getConfig()).user).toMatchObject({ sway: userConfig.sway_MAX })
  })

  it('gives somebody signed in their own Sway back on a skip', () => {
    const { tour, getConfig } = setup({ isSignedIn: true })
    tour.restart()
    expect(getConfig().user.sway.value).toBe(userConfig.sway_MAX)
    tour.skip()
    expect(getConfig().user.sway.value).toBe(userConfig.sway_DEFAULT)
  })

  it('brings the logo in when the look had none', () => {
    const { tour, on, set } = setup()
    set('logo', false)
    tour.restart()
    expect(on()).toEqual(['logo'])
  })

  it('leaves a step\'s layer to the visitor on desktop and turns it on on a phone', () => {
    const desktop = setup()
    desktop.tour.restart()
    desktop.goTo('fractal')
    expect(desktop.on()).toEqual(['logo'])
    const phone = setup({ isPhone: true })
    phone.tour.restart()
    phone.goTo('orbit')
    expect(phone.on()).toEqual(['fractal', 'orbit', 'logo'])
  })

  it('leaves a layer the visitor turned off again off', () => {
    const { tour, on, goTo, set } = setup({ isPhone: true })
    tour.restart()
    goTo('layers')
    set('fractal', false)
    tour.next()
    expect(on()).toEqual(['orbit', 'logo', 'video'])
  })

  it('leaves only Wob Wob on as it starts, and switches it off too as the effects step starts, without passing for the visitor', () => {
    const config = fresh()
    config.effects.glow.value = true
    config.effects.kaleidoscope.value = true
    const { tour, goTo, getConfig, heard, load } = setup({ config })
    const effectsOn = (): string[] => ALL_EFFECT_KEYS.filter((key) => getConfig().effects[key].value)
    tour.restart()
    goTo('layers')
    expect(effectsOn()).toEqual(['wobWob'])
    goTo('effects')
    expect(effectsOn()).toEqual([])
    expect(heard).toEqual([])
    load({ ...getConfig(), effects: { ...getConfig().effects, glow: { ...getConfig().effects.glow, value: true } } })
    tour.handle({ type: 'effect', effect: 'glow', on: true })
    goTo('steering')
    expect(effectsOn()).toEqual(['glow'])
  })

  it('puts on the clip with somebody in it as the video step starts, which is no pick of the visitor\'s', () => {
    const { tour, goTo, getConfig, heard } = setup()
    tour.restart()
    goTo('logo')
    expect(getConfig().video.clips).not.toEqual([PERSON_CLIP])
    goTo('video')
    expect(getConfig().video.clips).toEqual([PERSON_CLIP])
    expect(heard).toEqual([])
  })

  it('shows every layer that is on at its own strength from the layers step on, and turns none on', () => {
    const { tour, goTo, set, on, dims } = setup()
    tour.restart()
    goTo('fractal')
    set('fractal', true)
    expect(dims().logo).toBeCloseTo(DIMMED)
    goTo('layers')
    expect(on()).toEqual(['fractal', 'logo'])
    expect(dims()).toEqual({ fractal: 1, logo: 1 })
  })

  it('keeps a guest\'s layers on a skip', () => {
    const { tour, on, goTo, set } = setup()
    tour.restart()
    goTo('fractal')
    set('fractal', true)
    tour.skip()
    expect(on()).toEqual(['fractal', 'logo'])
  })

  it('gives somebody signed in their own look back on a skip, also after a restart halfway', () => {
    const config = fresh()
    const { tour, getConfig, goTo } = setup({ isSignedIn: true, config })
    tour.restart()
    goTo('orbit')
    tour.restart()
    tour.skip()
    expect(getConfig()).toBe(config)
  })

  it('gives somebody signed in their own look back when they leave the save step unsaved, once', () => {
    const config = fresh()
    const { tour, getConfig, goTo } = setup({ isSignedIn: true, config })
    tour.restart()
    goTo('save')
    lookBack.ask()
    tour.next()
    expect(getConfig()).toBe(config)
    expect(lookBack.isAsked).toBe(false)
  })

  it('keeps what somebody signed in made once the tour is over', () => {
    const { tour, on } = setup({ isSignedIn: true })
    tour.restart()
    while (tour.getSnapshot().status === 'active') tour.next()
    expect(tour.getSnapshot().status).toBe('closing')
    tour.finishClosing()
    tour.finishBowOut()
    expect(on()).toEqual(['logo'])
  })

  it('leaves the stack as it was through the bow out, and the saved preset loads the same one', () => {
    const { tour, goTo, set, getConfig, load, dims } = setup()
    tour.restart()
    goTo('layers')
    TYPES.forEach((type) => set(type, true))
    const { layers } = getConfig()
    const { orbit, fractal } = layers.meta
    load({
      ...getConfig(),
      layers: {
        order: ['logo', 'video', 'orbit', 'fractal'],
        meta: { ...layers.meta, orbit: { ...orbit, opacity: { ...orbit.opacity, value: 0.4 }, blendMode: 'difference' }, fractal: { ...fractal, opacity: { ...fractal.opacity, value: 0.7 }, blendMode: 'screen' } },
      },
    })
    set('orbit', false)
    goTo('save')
    const before = getConfig()
    const stored = toStoredConfig(before)
    tour.next()
    tour.finishClosing()
    tour.finishBowOut()
    expect(getConfig()).toBe(before)
    expect(Object.values(dims()).every((dim) => dim === 1)).toBe(true)
    const sent: Record<string, unknown> = JSON.parse(JSON.stringify(stored))
    expect(readPreset(sent).config.layers).toEqual(before.layers)
  })
})

describe('a tour picked up after a reload', () => {
  /** The page as it boots on the look kept at the reload. */
  const reloaded = (make: (config: AppConfig) => AppConfig, isPhone = false) => {
    const kept: Record<string, unknown> = JSON.parse(JSON.stringify(toStoredConfig(make(fresh()))))
    return setup({ isPhone, config: readPreset(kept).config })
  }
  const onlyOn = (...shown: LayerType[]) => (config: AppConfig): AppConfig =>
    ({ ...config, layers: TYPES.reduce((layers, type) => setEnabledInStack(layers, type, shown.includes(type)), config.layers) })

  it('leaves the layers, the Sway and the effects as the visitor had them', () => {
    const { tour, getConfig, on, heard } = reloaded((config) => ({
      ...onlyOn('logo', 'fractal')(config),
      user: { ...config.user, sway: { ...config.user.sway, value: 0.25 } },
      effects: { ...config.effects, glow: { ...config.effects.glow, value: true } },
    }))
    const before = getConfig()
    tour.resume('orbit', true)
    expect(getConfig()).toBe(before)
    expect(on()).toEqual(['fractal', 'logo'])
    expect(heard).toEqual([])
  })

  it('still sets the step up: its layer on a phone, and the effects off for the effects step', () => {
    const phone = reloaded(onlyOn('logo', 'fractal'), true)
    phone.tour.resume('orbit', true)
    expect(phone.on()).toEqual(['fractal', 'orbit', 'logo'])
    expect(phone.heard).toEqual([])

    const effects = reloaded((config) => ({ ...config, effects: { ...config.effects, glow: { ...config.effects.glow, value: true } } }))
    effects.tour.resume('effects', true)
    expect(ALL_EFFECT_KEYS.filter((effect) => effects.getConfig().effects[effect].value)).toEqual([])
  })

  it('dims around the step\'s layer, and goes on as any tour', () => {
    const { tour, dims, on } = reloaded(onlyOn('logo', 'fractal'), true)
    tour.resume('orbit', true)
    expect(dims().orbit).toBe(1)
    expect(dims().fractal).toBeCloseTo(DIMMED)
    tour.next()
    expect(on()).toEqual(['fractal', 'orbit', 'logo'])
    expect(dims().logo).toBe(1)
  })

  it('starts from the logo alone again when the tour is taken from the start', () => {
    const { tour, on } = reloaded(onlyOn('logo', 'fractal', 'orbit'))
    tour.resume('logo', true)
    tour.restart()
    expect(on()).toEqual(['logo'])
  })
})

describe('the tour\'s dimming', () => {
  const ALL = { fractal: 1, orbit: 1, logo: 1, video: 1 }

  it.each(TOUR_STEPS.map(({ id, layer }) => [id, layer] as const))('%s: only a layer step dims, everything but its layer', (id, layer) => {
    const { tour, dims, goTo, set } = setup()
    tour.restart()
    goTo(id)
    TYPES.forEach((type) => set(type, true))
    const dimmed = Object.fromEntries(TYPES.map((type) => [type, type === layer ? 1 : DIMMED]))
    const expected: Record<string, number> = layer ? dimmed : ALL
    TYPES.forEach((type) => expect(dims()[type]).toBeCloseTo(expected[type] ?? NaN))
  })

  it('waits for the step\'s layer, and follows whatever is on after a preset load', () => {
    const { tour, dims, goTo, set, load } = setup()
    tour.restart()
    goTo('fractal')
    expect(dims()).toEqual({ logo: 1 })
    set('fractal', true)
    expect(dims().logo).toBeCloseTo(DIMMED)
    expect(dims().fractal).toBe(1)
    load(fresh())
    expect(dims().video).toBeCloseTo(DIMMED)
    expect(dims().fractal).toBe(1)
    expect(tour.getSnapshot().step.id).toBe('fractal')
  })

  it('is gone after a skip', () => {
    const { tour, dims, goTo, set } = setup()
    tour.restart()
    goTo('orbit')
    set('orbit', true)
    tour.skip()
    expect(dims()).toEqual({ orbit: 1, logo: 1 })
  })

  it('never reaches the config, what would be saved, or the baseline', () => {
    const config = fresh()
    const baseline = config
    const untouched = structuredClone(config)
    const { tour, dims, goTo, set, getConfig } = setup({ config })
    tour.restart()
    goTo('video')
    TYPES.forEach((type) => set(type, true))
    const before = getConfig()
    const stored = structuredClone(toStoredConfig(before))
    expect(dims().logo).toBeCloseTo(DIMMED)
    expect(getConfig()).toBe(before)
    expect(toStoredConfig(getConfig())).toEqual(stored)
    // All but what the tour sets itself: the Sway, the effects and the clip with somebody in it.
    const own = structuredClone(untouched)
    own.user.sway.value = userConfig.sway_MAX
    ALL_EFFECT_KEYS.forEach((key) => { own.effects[key].value = key === 'wobWob' })
    own.video.clips = [PERSON_CLIP]
    expect(toStoredConfig(getConfig())).toEqual(toStoredConfig(own))
    expect(baseline).toEqual(untouched)
  })

  it('builds the dimmed layers once for as long as nothing changes, since it runs every frame', () => {
    const { layers } = fresh()
    const dimming = new TourDimming()
    expect(dimming.apply(layers)).toBe(layers.meta)
    dimming.setFocus('fractal')
    const first = dimming.apply(layers)
    expect(dimming.apply(layers)).toBe(first)
    expect(dimming.apply({ ...layers })).not.toBe(first)
  })

  it('leaves a hidden layer out of the picture and out of nothing else', () => {
    const dimming = new TourDimming()
    const { layers } = fresh()
    const drawn = dimming.apply(layers, 'logo')
    expect(drawn.logo.opacity.value).toBe(0)
    expect(drawn.orbit).toBe(layers.meta.orbit)
    expect(layers.meta.logo.opacity.value).toBeGreaterThan(0)
    expect(dimming.apply(layers, 'logo')).toBe(drawn)
    expect(dimming.apply(layers)).toBe(layers.meta)
  })
})

describe('a step reached during a premium preview', () => {
  it('switches its layer on once the preview has put the look back', () => {
    const { tour, goTo, on, startPreview, endPreview } = setup({ isPhone: true })
    tour.restart()
    goTo('fractal')
    startPreview(fresh())
    tour.next()
    endPreview()
    expect(on()).toEqual(['fractal', 'orbit', 'logo'])
  })

  it('switches the effects off once the preview has put them back', () => {
    const config = fresh()
    config.effects.glow.value = true
    const { tour, goTo, getConfig, heard, startPreview, endPreview } = setup({ config })
    tour.restart()
    goTo('layers')
    startPreview(fresh())
    goTo('effects')
    endPreview()
    expect(getConfig().effects.glow.value).toBe(false)
    expect(heard).toEqual([])
  })

  it('does neither once the tour has left that step', () => {
    const config = fresh()
    const { tour, goTo, on, getConfig, startPreview, endPreview } = setup({ config, isPhone: true })
    tour.restart()
    goTo('layers')
    startPreview(fresh())
    goTo('effects')
    tour.next()
    endPreview()
    expect(getConfig().effects.wobWob.value).toBe(true)
    tour.restart()
    startPreview(getConfig())
    goTo('video')
    tour.skip()
    endPreview()
    expect(on()).toEqual(['logo'])
  })
})
