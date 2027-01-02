import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpgradeSource } from '../../analytics'
import { PREMIUM_PREVIEW_MESSAGE } from '../../config/plans.config'
import { PreviewLock } from '../presets/previewLock'
import { PreviewTrial, TRIAL_DURATION_S } from '../presets/previewTrial'
import { pickOption } from './optionPick'

type Config = { orbit: number; radius: number; logo: string; chips: readonly string[] }
type Look = { config: Config }

const HOPALONG = 0
const GOLDEN = 1

/** A page: the live config, its lock and the options' preview. */
const setUp = (start: Partial<Config> = {}) => {
  let config: Config = { orbit: HOPALONG, radius: 3, logo: 'single', chips: [], ...start }
  let allOptions = false
  let tourUnlocked = false
  let loads = 0
  const previewed = new Set<string>()
  const lock = new PreviewLock()
  const requestUpgrade = vi.fn<(reason: string, from: UpgradeSource) => void>()
  const revert = ({ config: before }: Look): void => {
    config = before
    loads++
  }
  const deps = {
    lock,
    snapshot: (): Look => ({ config }),
    revert,
    isPreviewedToday: (key: string): boolean => previewed.has(key),
    recordPreview: (key: string): void => { previewed.add(key) },
  }
  const trial = new PreviewTrial<Look>({ ...deps, loadCount: () => loads })
  const pickDeps = () => ({ access: { entitlements: { features: { allOptions, customFractalPath: allOptions } }, tourUnlocked, isSignedIn: false }, getConfig: () => config, trial, lock, requestUpgrade })
  return {
    lock, trial, requestUpgrade,
    /** The preset list's own preview, on the same lock. */
    presetTrial: new PreviewTrial<Look>(deps),
    config: () => config,
    subscribePlan: () => { allOptions = true },
    setTour: (on: boolean) => { tourUnlocked = on },
    previewed,
    loadPreset: (next: Partial<Config>) => { config = { ...config, ...next }; loads++ },
    pickOrbit: (orbit: number) => pickOption({
      group: 'orbitType', option: orbit, name: 'Golden', isOn: (c: Config) => c.orbit === orbit, apply: () => { config = { ...config, orbit, radius: 9 } },
    }, pickDeps()),
    pickLogo: (logo: string) => pickOption({
      group: 'logoType', option: logo, name: logo, isOn: (c: Config) => c.logo === logo, apply: () => { config = { ...config, logo } },
    }, pickDeps()),
    /** An outline effect of the people: `glow` is free, the others are not. */
    clickChip: (chip: string, more: { whenShown?: () => Promise<boolean>; hasLayer?: boolean } = {}) => pickOption({
      group: 'peopleOutline', option: chip, name: chip, combines: true, isOn: (c: Config) => c.chips.includes(chip),
      apply: () => { config = { ...config, chips: config.chips.includes(chip) ? config.chips.filter((each) => each !== chip) : [...config.chips, chip] } },
      ...more,
    }, pickDeps()),
  }
}

/** Lets a preview get ready, then runs its whole time. */
const runOut = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(TRIAL_DURATION_S * 1000)
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('picking one of a list', () => {
  it('previews a premium type for 15 s with the lock on, then prompts, and puts the look back once dismissed', async () => {
    const page = setUp()
    page.pickOrbit(GOLDEN)
    expect(page.config()).toMatchObject({ orbit: GOLDEN, radius: 9 })
    expect(page.lock.isLocked()).toBe(true)
    expect(page.lock.getOpenPicker()).toBe('orbitType')

    await vi.advanceTimersByTimeAsync((TRIAL_DURATION_S - 1) * 1000)
    expect(page.trial.getState()).toMatchObject({ modalVisible: false, secondsLeft: 1 })
    await vi.advanceTimersByTimeAsync(1000)
    expect(page.trial.getState()).toEqual({ modalVisible: true, name: 'Golden', secondsLeft: null })
    expect(page.lock.isLocked()).toBe(true)

    page.trial.dismiss()
    expect(page.config()).toMatchObject({ orbit: HOPALONG, radius: 3 })
    expect(page.lock.isLocked()).toBe(false)
    expect(page.requestUpgrade).not.toHaveBeenCalled()
  })

  it('opens the upgrade prompt at once the second time that day', async () => {
    const page = setUp()
    page.pickOrbit(GOLDEN)
    await runOut()
    page.trial.dismiss()
    page.pickOrbit(GOLDEN)
    expect(page.requestUpgrade).toHaveBeenCalledWith(expect.stringContaining('Golden'), 'premium option')
    expect(page.config().orbit).toBe(HOPALONG)
    expect(page.lock.isLocked()).toBe(false)
  })

  it('previews Edge, Tree and Spiral and just sets Single, Zoom and Ring', () => {
    for (const logo of ['edge', 'tree', 'spiral']) {
      const page = setUp()
      page.pickLogo(logo)
      expect(page.lock.isLocked()).toBe(true)
    }
    for (const logo of ['single', 'zoom', 'ring']) {
      const page = setUp({ logo: 'tree' })
      page.pickLogo(logo)
      expect(page.config().logo).toBe(logo)
      expect(page.lock.isLocked()).toBe(false)
    }
  })

  it('switches back to the type from before with its knobs, or on to another free one', () => {
    const back = setUp()
    back.pickOrbit(GOLDEN)
    back.pickOrbit(HOPALONG)
    expect(back.config()).toMatchObject({ orbit: HOPALONG, radius: 3 })
    expect(back.lock.isLocked()).toBe(false)

    const on = setUp()
    on.pickLogo('edge')
    on.pickLogo('ring')
    expect(on.config().logo).toBe('ring')
    expect(on.lock.isLocked()).toBe(false)
  })

  it('goes from one preview to the next with a time of its own, and back to the look from before both', async () => {
    const page = setUp({ logo: 'zoom' })
    page.pickLogo('edge')
    await vi.advanceTimersByTimeAsync(10_000)
    page.pickLogo('tree')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(page.trial.getState().modalVisible).toBe(false)
    await vi.advanceTimersByTimeAsync(5000)
    expect(page.trial.getState()).toMatchObject({ modalVisible: true, name: 'tree' })
    page.trial.dismiss()
    expect(page.config().logo).toBe('zoom')
  })

  it('keeps running when the previewed type is picked again', () => {
    const page = setUp()
    page.pickOrbit(GOLDEN)
    page.pickOrbit(GOLDEN)
    expect(page.lock.isLocked()).toBe(true)
    expect(page.requestUpgrade).not.toHaveBeenCalled()
  })

  it('leaves a premium type that came with a preset alone, and returns to it from a preview of another', async () => {
    const page = setUp({ logo: 'tree' })
    page.pickLogo('tree')
    await runOut()
    expect(page.lock.isLocked()).toBe(false)
    page.pickLogo('spiral')
    page.pickLogo('tree')
    expect(page.config().logo).toBe('tree')
    expect(page.lock.isLocked()).toBe(false)
  })

  it('sets any type on a plan with every option', () => {
    const page = setUp()
    page.subscribePlan()
    page.pickOrbit(GOLDEN)
    expect(page.config().orbit).toBe(GOLDEN)
    expect(page.lock.isLocked()).toBe(false)
  })
})

describe('during a tour', () => {
  it('sets a premium type with no preview, no record and no lock', async () => {
    const page = setUp()
    page.setTour(true)
    page.pickOrbit(GOLDEN)
    page.pickLogo('tree')
    await runOut()
    expect(page.config()).toMatchObject({ orbit: GOLDEN, logo: 'tree' })
    expect(page.trial.getLook()).toBeNull()
    expect(page.trial.getState().modalVisible).toBe(false)
    expect(page.lock.isLocked()).toBe(false)
    expect(page.previewed.size).toBe(0)
    expect(page.requestUpgrade).not.toHaveBeenCalled()
  })

  it('leaves the type in use once it ends, and previews the others again', () => {
    const page = setUp()
    page.setTour(true)
    page.pickLogo('tree')
    page.setTour(false)
    page.pickLogo('tree')
    expect(page.config().logo).toBe('tree')
    expect(page.lock.isLocked()).toBe(false)
    page.pickLogo('edge')
    expect(page.lock.isLocked()).toBe(true)
  })
})

describe('chips that combine', () => {
  it('previews a premium chip on top of the ones that are on for 15 s, then prompts, and turns it off again once dismissed', async () => {
    const page = setUp({ chips: ['glow'] })
    page.clickChip('contours')
    expect(page.config().chips).toEqual(['glow', 'contours'])
    expect(page.lock.getOpenPicker()).toBe('peopleOutline')
    await runOut()
    expect(page.trial.getState()).toMatchObject({ modalVisible: true, name: 'contours' })
    page.trial.dismiss()
    expect(page.config().chips).toEqual(['glow'])
    expect(page.lock.isLocked()).toBe(false)
    // Once a day; the next one has a preview of its own.
    page.clickChip('contours')
    expect(page.requestUpgrade).toHaveBeenCalledWith(expect.stringContaining('contours'), 'premium option')
    expect(page.config().chips).toEqual(['glow'])
    page.clickChip('disperse')
    expect(page.config().chips).toEqual(['glow', 'disperse'])
  })

  it('ends the preview when the previewed chip is turned off', () => {
    const page = setUp({ chips: ['glow'] })
    page.clickChip('contours')
    page.clickChip('contours')
    expect(page.config().chips).toEqual(['glow'])
    expect(page.lock.isLocked()).toBe(false)
  })

  it('ends the preview for a click on a free chip, which still does what it says', () => {
    const off = setUp({ chips: ['glow'] })
    off.clickChip('contours')
    off.clickChip('glow')
    expect(off.config().chips).toEqual([])

    const on = setUp()
    on.clickChip('contours')
    on.clickChip('glow')
    expect(on.config().chips).toEqual(['glow'])
    expect(on.lock.isLocked()).toBe(false)
  })

  it('leaves a free chip on for good', async () => {
    const page = setUp()
    page.clickChip('glow')
    await runOut()
    expect(page.config().chips).toEqual(['glow'])
    expect(page.lock.isLocked()).toBe(false)
    expect(page.previewed.size).toBe(0)
  })

  it('turns off a premium chip that came with a preset without a preview', () => {
    const page = setUp({ chips: ['contours', 'shockwave'] })
    page.clickChip('contours')
    expect(page.config().chips).toEqual(['shockwave'])
    expect(page.lock.isLocked()).toBe(false)
    expect(page.previewed.size).toBe(0)
  })
})

describe('an effect that takes a while to show', () => {
  /** A people model that answers when told to. */
  const model = () => {
    let settle = (_isShown: boolean): void => undefined
    const whenShown = vi.fn(() => new Promise<boolean>((resolve) => { settle = resolve }))
    return { whenShown, answer: async (isShown: boolean): Promise<void> => { settle(isShown); await vi.advanceTimersByTimeAsync(0) } }
  }

  it('counts the 15 s from when it shows', async () => {
    const page = setUp()
    const { whenShown, answer } = model()
    page.clickChip('contours', { whenShown })
    await runOut()
    expect(page.config().chips).toEqual(['contours'])
    expect(page.lock.isLocked()).toBe(true)
    expect(page.trial.getState()).toMatchObject({ modalVisible: false, secondsLeft: null })
    await answer(true)
    expect(page.trial.getState().secondsLeft).toBe(TRIAL_DURATION_S)
    await runOut()
    expect(page.trial.getState().modalVisible).toBe(true)
  })

  it('goes off again without using up its preview when it can\'t show here', async () => {
    const page = setUp({ chips: ['glow'] })
    const { whenShown, answer } = model()
    page.clickChip('contours', { whenShown })
    await answer(false)
    expect(page.config().chips).toEqual(['glow'])
    expect(page.lock.isLocked()).toBe(false)
    expect(page.trial.getState().modalVisible).toBe(false)
    page.clickChip('contours', { whenShown })
    await answer(true)
    expect(page.trial.getState().secondsLeft).toBe(TRIAL_DURATION_S)
    expect(page.requestUpgrade).not.toHaveBeenCalled()
  })

  it('keeps its preview for later when it is turned off before it shows', async () => {
    const page = setUp()
    const { whenShown, answer } = model()
    page.clickChip('contours', { whenShown })
    page.clickChip('contours', { whenShown })
    await answer(true)
    expect(page.config().chips).toEqual([])
    expect(page.lock.isLocked()).toBe(false)
    expect(page.previewed.size).toBe(0)
  })

  it('is waited for only by a preview', () => {
    const page = setUp()
    const { whenShown } = model()
    page.clickChip('glow', { whenShown })
    page.subscribePlan()
    page.clickChip('contours', { whenShown })
    expect(page.config().chips).toEqual(['glow', 'contours'])
    expect(whenShown).not.toHaveBeenCalled()
  })

  it('prompts at once, with its preview still to come, while its layer is off', () => {
    const page = setUp()
    page.clickChip('contours', { hasLayer: false })
    expect(page.requestUpgrade).toHaveBeenCalledWith(expect.stringContaining('contours'), 'premium option')
    expect(page.config().chips).toEqual([])
    expect(page.lock.isLocked()).toBe(false)
    page.clickChip('contours')
    expect(page.lock.isLocked()).toBe(true)
    // A free one can be set up before its layer is on, and one that is on can always go off.
    const other = setUp({ chips: ['disperse'] })
    other.clickChip('glow', { hasLayer: false })
    other.clickChip('disperse', { hasLayer: false })
    expect(other.config().chips).toEqual(['glow'])
  })
})

describe('with a preset', () => {
  it('takes no pick while a premium preset is previewed', () => {
    const page = setUp()
    page.presetTrial.start({ key: 'preset', name: 'Pack', show: () => page.loadPreset({ orbit: GOLDEN }) })
    page.pickLogo('ring')
    expect(page.requestUpgrade).toHaveBeenCalledWith(PREMIUM_PREVIEW_MESSAGE, 'preview lock')
    expect(page.config().logo).toBe('single')
    expect(page.lock.getOpenPicker()).toBeNull()
  })

  it('ends an option\'s preview, look put back, when a preset is previewed or loaded', async () => {
    const page = setUp()
    page.pickOrbit(GOLDEN)
    page.presetTrial.start({ key: 'preset', name: 'Pack', show: () => page.loadPreset({ logo: 'tree' }) })
    expect(page.trial.getLook()).toBeNull()
    expect(page.lock.isLocked()).toBe(true)
    expect(page.lock.getOpenPicker()).toBeNull()
    await runOut()
    expect(page.presetTrial.getState().modalVisible).toBe(true)
    page.presetTrial.dismiss()
    expect(page.config()).toEqual({ orbit: HOPALONG, radius: 3, logo: 'single', chips: [] })

    page.pickLogo('edge')
    page.presetTrial.cancel()
    expect(page.config().logo).toBe('single')
    expect(page.lock.isLocked()).toBe(false)
  })

  it('keeps a preset that loaded over an option\'s preview by itself (a shared link), and unlocks', async () => {
    const page = setUp()
    page.pickOrbit(GOLDEN)
    page.loadPreset({ logo: 'ring', orbit: HOPALONG })
    await runOut()
    expect(page.trial.getState().modalVisible).toBe(false)
    expect(page.lock.isLocked()).toBe(false)
    expect(page.config().logo).toBe('ring')
  })

  it('starts the time once what is previewed shows, and not at all when it ended before that', async () => {
    const page = setUp()
    let show = (): void => undefined
    page.presetTrial.start({ key: 'slow', name: 'Pack', show: () => new Promise<void>((resolve) => { show = resolve }) })
    await runOut()
    expect(page.presetTrial.getState()).toMatchObject({ modalVisible: false, secondsLeft: null })
    show()
    await vi.advanceTimersByTimeAsync(0)
    expect(page.presetTrial.getState().secondsLeft).toBe(TRIAL_DURATION_S)

    page.presetTrial.start({ key: 'slower', name: 'Pack', show: () => new Promise<void>((resolve) => { show = resolve }) })
    page.presetTrial.dismiss()
    show()
    await runOut()
    expect(page.presetTrial.getState().modalVisible).toBe(false)
  })
})
