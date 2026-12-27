import { describe, expect, it } from 'vitest'

import { configDefaults, LayersConfigSection, PeopleConfigSection, PeopleTrail } from '../../config/configDefaults'
import { LIVE_CLIP } from '../../config/video.config'
import { effectsUseMask, logoFollows, peopleSourceKind, planLayers, usesFollow, usesLean, usesOutlines, usesPeopleMask, usesRegions, usesThirdEye, usesTunnel, wantsRegions } from './plan'

// The logo layer is switched off here so each test starts from video, fractal and orbit only.
const makeLayers = (): LayersConfigSection => {
  const layers = structuredClone(configDefaults.layers)
  layers.meta.logo.enabled.value = false
  return layers
}

describe('planLayers', () => {
  it('lists enabled layers front to back, reversing layers.order', () => {
    const layers = makeLayers()
    layers.order = ['video', 'fractal', 'orbit', 'logo']
    layers.meta.logo.enabled.value = true
    expect(planLayers(layers.order, layers.meta).map(({ key }) => key)).toEqual(['logo', 'orbit', 'fractal', 'video'])
  })

  it('skips disabled layers', () => {
    const layers = makeLayers()
    expect(planLayers(layers.order, layers.meta).map(({ key }) => key)).toEqual(['orbit', 'fractal', 'video'])
  })

  it('skips layers at zero opacity', () => {
    const layers = makeLayers()
    layers.meta.fractal.opacity.value = 0
    expect(planLayers(layers.order, layers.meta).map(({ key }) => key)).toEqual(['orbit', 'video'])
  })

  it('carries each layer opacity', () => {
    const layers = makeLayers()
    layers.meta.orbit.opacity.value = 0.4
    expect(planLayers(layers.order, layers.meta)[0]).toEqual({ key: 'orbit', opacity: 0.4, blendMode: 'screen', region: 'everywhere' })
  })

  it('carries each layer blend mode: logo overs, orbit screens, fractal and video mask', () => {
    const layers = makeLayers()
    layers.meta.logo.enabled.value = true
    const blends = Object.fromEntries(planLayers(layers.order, layers.meta).map(({ key, blendMode }) => [key, blendMode]))
    expect(blends).toEqual({ logo: 'over', orbit: 'screen', fractal: 'mask', video: 'mask' })
  })
})

describe('regions', () => {
  it('carries each layer region, which is Everywhere by default', () => {
    const layers = makeLayers()
    layers.meta.fractal.region = 'people'
    const regions = Object.fromEntries(planLayers(layers.order, layers.meta).map(({ key, region }) => [key, region]))
    expect(regions).toEqual({ orbit: 'everywhere', fractal: 'people', video: 'everywhere' })
  })

  it('are in use only while a layer with one is drawn, fading out included', () => {
    const layers = makeLayers()
    expect(usesRegions(planLayers(layers.order, layers.meta))).toBe(false)
    layers.meta.fractal.region = 'background'
    expect(usesRegions(planLayers(layers.order, layers.meta))).toBe(true)
    layers.meta.fractal.enabled.value = false
    expect(usesRegions(planLayers(layers.order, layers.meta, { fractal: 0.5 }))).toBe(true)
    expect(usesRegions(planLayers(layers.order, layers.meta))).toBe(false)
  })
})

describe('wantsRegions', () => {
  it('counts a region only on a layer that is on, in the stack and not at opacity 0', () => {
    const layers = makeLayers()
    expect(wantsRegions(layers.order, layers.meta)).toBe(false)
    layers.meta.fractal.region = 'people'
    expect(wantsRegions(layers.order, layers.meta)).toBe(true)
    expect(wantsRegions(layers.order.filter((id) => id !== 'fractal'), layers.meta)).toBe(false)
    layers.meta.fractal.opacity.value = 0
    expect(wantsRegions(layers.order, layers.meta)).toBe(false)
    layers.meta.fractal.opacity.value = 1
    layers.meta.fractal.enabled.value = false
    expect(wantsRegions(layers.order, layers.meta)).toBe(false)
  })
})

describe('planLayers with effective opacity', () => {
  it('uses the in-flight value instead of the target', () => {
    const layers = makeLayers()
    layers.meta.orbit.enabled.value = false
    expect(planLayers(layers.order, layers.meta, { orbit: 0.5 })[0]).toEqual({ key: 'orbit', opacity: 0.5, blendMode: 'screen', region: 'everywhere' })
  })

  it('drops a layer once its effective opacity reaches 0', () => {
    expect(planLayers(makeLayers().order, makeLayers().meta, { orbit: 0 }).map(({ key }) => key)).toEqual(['fractal', 'video'])
  })
})

describe('peopleSourceKind', () => {
  it('is what the Video layer shows', () => {
    const layers = makeLayers()
    expect(peopleSourceKind(layers, ['earth.mp4'])).toBe('clip')
    expect(peopleSourceKind(layers, [LIVE_CLIP])).toBe('camera')
    expect(peopleSourceKind(layers, [])).toBeNull()
  })

  it('is nothing with Video off, but still counts at opacity 0', () => {
    const layers = makeLayers()
    layers.meta.video.opacity.value = 0
    expect(peopleSourceKind(layers, ['earth.mp4'])).toBe('clip')
    layers.meta.video.enabled.value = false
    expect(peopleSourceKind(layers, ['earth.mp4'])).toBeNull()
  })
})

describe('effectsUseMask', () => {
  const withTrail = (trail: PeopleTrail): PeopleConfigSection => ({ ...configDefaults.people, trail: { ...configDefaults.people.trail, value: trail } })

  it('counts a trail as using the mask, with no region set', () => {
    const layers = makeLayers()
    expect(wantsRegions(layers.order, layers.meta)).toBe(false)
    expect(effectsUseMask(layers, withTrail('off'))).toBe(false)
    expect(effectsUseMask(layers, withTrail('smear'))).toBe(true)
    expect(usesPeopleMask(layers, withTrail('color'))).toBe(true)
    expect(usesPeopleMask(layers, withTrail('off'))).toBe(false)
  })

  it('counts no trail with Video at 0%, where none can show', () => {
    const layers = makeLayers()
    layers.meta.video.opacity.value = 0
    expect(effectsUseMask(layers, withTrail('smear'))).toBe(false)
    expect(usesPeopleMask(layers, withTrail('smear'))).toBe(false)
    layers.meta.video.opacity.value = 0.5
    expect(effectsUseMask(layers, withTrail('smear'))).toBe(true)
  })

  it('does not with Video off or out of the stack, where there is nobody to find', () => {
    const off = makeLayers()
    off.meta.video.enabled.value = false
    expect(effectsUseMask(off, withTrail('echoes'))).toBe(false)
    const out = makeLayers()
    out.order = ['fractal', 'orbit']
    expect(effectsUseMask(out, withTrail('echoes'))).toBe(false)
  })

  it('counts each outline effect, alone, so a preset with only one starts the model and waits for it on load', () => {
    const layers = makeLayers()
    ;(['contours', 'shockwave', 'glow', 'disperse'] as const).forEach((key) => {
      const people = structuredClone(configDefaults.people)
      expect(usesOutlines(people)).toBe(false)
      people[key].value = true
      expect(usesOutlines(people)).toBe(true)
      expect(effectsUseMask(layers, people)).toBe(true)
      // What main.ts and ConfigProvider.loadPreset ask before they hold a look back for the model.
      expect(usesPeopleMask(layers, people)).toBe(true)
      expect(peopleSourceKind(layers, ['earth.mp4'])).toBe('clip')
    })
  })

  it('counts an outline with Video at 0%, where only the outline shows', () => {
    const layers = makeLayers()
    layers.meta.video.opacity.value = 0
    const people = structuredClone(configDefaults.people)
    people.contours.value = true
    expect(wantsRegions(layers.order, layers.meta)).toBe(false)
    expect(effectsUseMask(layers, people)).toBe(true)
    expect(usesPeopleMask(layers, people)).toBe(true)
  })

  it('counts no outline with Video off or out of the stack, so nothing runs', () => {
    const people = structuredClone(configDefaults.people)
    people.contours.value = true
    people.shockwave.value = true
    people.glow.value = true
    const off = makeLayers()
    off.meta.video.enabled.value = false
    expect(usesPeopleMask(off, people)).toBe(false)
    const out = makeLayers()
    out.order = ['fractal', 'orbit']
    expect(usesPeopleMask(out, people)).toBe(false)
  })

  it('still counts a region with every effect off', () => {
    const layers = makeLayers()
    layers.meta.fractal.region = 'people'
    expect(usesPeopleMask(layers, withTrail('off'))).toBe(true)
  })
})

describe('the Follow effects', () => {
  const withFollow = (...on: ('thirdEye' | 'tunnel' | 'lean')[]): PeopleConfigSection => {
    const people = structuredClone(configDefaults.people)
    on.forEach((key) => {
      people[key].value = true
    })
    return people
  }
  const without = (...off: ('orbit' | 'fractal' | 'video')[]): LayersConfigSection => {
    const layers = makeLayers()
    off.forEach((key) => {
      layers.meta[key].enabled.value = false
    })
    return layers
  }

  it('count as using the mask, each alone, so a preset with only one starts the model and waits for it on load', () => {
    const layers = makeLayers()
    expect(effectsUseMask(layers, withFollow())).toBe(false)
    expect(effectsUseMask(layers, withFollow('tunnel'))).toBe(true)
    expect(effectsUseMask(layers, withFollow('lean'))).toBe(true)
    expect(usesPeopleMask(layers, withFollow('tunnel'))).toBe(true)
    expect(usesPeopleMask(layers, withFollow('lean'))).toBe(true)
  })

  it('count with Video at 0%, but not with it off or out of the stack, where there is nobody to follow', () => {
    const faint = makeLayers()
    faint.meta.video.opacity.value = 0
    expect(effectsUseMask(faint, withFollow('tunnel', 'lean'))).toBe(true)
    expect(effectsUseMask(without('video'), withFollow('tunnel', 'lean'))).toBe(false)
    const out = makeLayers()
    out.order = ['fractal', 'orbit']
    expect(effectsUseMask(out, withFollow('tunnel', 'lean'))).toBe(false)
  })

  it('has Tunnel act on Orbit and the fractal: it stops only with both off', () => {
    expect(usesTunnel(makeLayers(), withFollow('tunnel'))).toBe(true)
    expect(usesTunnel(without('fractal'), withFollow('tunnel'))).toBe(true)
    expect(usesTunnel(without('orbit'), withFollow('tunnel'))).toBe(true)
    expect(usesTunnel(without('orbit', 'fractal'), withFollow('tunnel'))).toBe(false)
    expect(usesTunnel(makeLayers(), withFollow('lean'))).toBe(false)
    expect(effectsUseMask(without('orbit', 'fractal'), withFollow('tunnel'))).toBe(false)
  })

  it('has Lean act on Orbit and the fractal: it stops only with both off', () => {
    expect(usesLean(without('orbit'), withFollow('lean'))).toBe(true)
    expect(usesLean(without('fractal'), withFollow('lean'))).toBe(true)
    expect(usesLean(without('orbit', 'fractal'), withFollow('lean'))).toBe(false)
    expect(usesLean(makeLayers(), withFollow('tunnel'))).toBe(false)
    expect(effectsUseMask(without('orbit', 'fractal'), withFollow('lean'))).toBe(false)
    expect(usesFollow(without('orbit'), withFollow('tunnel', 'lean'))).toBe(true)
    expect(usesFollow(without('orbit', 'fractal'), withFollow('tunnel', 'lean'))).toBe(false)
  })

  // makeLayers has the Logo layer off.
  const withLogo = (layers: LayersConfigSection = makeLayers()): LayersConfigSection => {
    layers.meta.logo.enabled.value = true
    return layers
  }

  it('has the Third eye act on the Logo only: with the Logo off nothing is looked for, and it counts as using the mask with it on', () => {
    expect(usesThirdEye(withLogo(), withFollow('thirdEye'))).toBe(true)
    expect(usesThirdEye(makeLayers(), withFollow('thirdEye'))).toBe(false)
    expect(usesThirdEye(withLogo(), withFollow('tunnel', 'lean'))).toBe(false)
    expect(usesFollow(withLogo(without('orbit', 'fractal')), withFollow('thirdEye'))).toBe(true)
    expect(effectsUseMask(withLogo(), withFollow('thirdEye'))).toBe(true)
    expect(usesPeopleMask(withLogo(), withFollow('thirdEye'))).toBe(true)
    expect(effectsUseMask(makeLayers(), withFollow('thirdEye'))).toBe(false)
    expect(effectsUseMask(withLogo(without('video')), withFollow('thirdEye'))).toBe(false)
  })

  const CLIPS = ['earth.mp4']
  const follows = (layers: LayersConfigSection, people: PeopleConfigSection, clips = CLIPS, canFind = true): boolean =>
    logoFollows(layers, people, clips, { canFind })

  it('has the logo follow only with the Third eye on, a Logo layer and a Video layer to find the head in', () => {
    expect(follows(withLogo(), withFollow('thirdEye'))).toBe(true)
    expect(follows(withLogo(), withFollow())).toBe(false)
    expect(follows(withLogo(), withFollow('tunnel', 'lean'))).toBe(false)
    expect(follows(makeLayers(), withFollow('thirdEye'))).toBe(false)
    expect(follows(withLogo(without('video')), withFollow('thirdEye'))).toBe(false)
    const faint = withLogo()
    faint.meta.video.opacity.value = 0
    expect(follows(faint, withFollow('thirdEye'))).toBe(true)
  })

  it('leaves the logo to be moved where nobody can be found: no clips, or no model to find them with', () => {
    expect(follows(withLogo(), withFollow('thirdEye'), [])).toBe(false)
    expect(follows(withLogo(), withFollow('thirdEye'), CLIPS, false)).toBe(false)
  })

  it('counts a logo still drawn off its stored place as following, whatever the switch says by now', () => {
    expect(logoFollows(withLogo(), withFollow(), CLIPS, { canFind: true, isOnHead: true })).toBe(true)
    expect(logoFollows(withLogo(), withFollow('thirdEye'), [], { canFind: false, isOnHead: true })).toBe(true)
  })
})
