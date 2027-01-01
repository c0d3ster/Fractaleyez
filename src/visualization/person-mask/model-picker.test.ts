import { beforeEach, describe, expect, it, vi } from 'vitest'

import { PEOPLE_RETRY_BASE_MS, PEOPLE_RETRY_HOLD_MS, PEOPLE_TRIAL_MS } from '../../config/quality.config'
import type { MaskFailure } from './mask-error'
import { ModelPicker } from './model-picker'
import type { MaskedFrame } from './person-mask-source'
import type { PeopleMaskModel, PersonMaskState } from './worker-person-mask'

const STEP_MS = 16
const FRAME: HTMLVideoElement = Object.create(null)

/** A model whose state and outline the test sets. */
const fakeModel = () => {
  const model = {
    state: { status: 'idle' } as PersonMaskState,
    latest: null as MaskedFrame<VideoFrame> | null,
    start: vi.fn(() => {
      if (model.state.status !== 'ready') model.state = { status: 'loading', loaded: 0, total: 0 }
    }),
    stop: vi.fn(() => {
      model.state = { status: 'idle' }
      model.latest = null
    }),
    getState: () => model.state,
    update: vi.fn(),
    idle: vi.fn(),
    getLatest: () => model.latest,
    preload: vi.fn(),
    prepareOffline: vi.fn(async () => true),
    isDownloaded: vi.fn(async () => false),
    /** Has finished loading, and has an outline of the picture that came then. */
    show: (arrivedAt = 0) => {
      model.state = { status: 'ready' }
      model.latest = Object.assign(Object.create(null), { arrivedAt })
    },
    fail: (reason: MaskFailure = 'no-webgpu') => {
      model.state = { status: 'failed', reason, message: '' }
      model.latest = null
    },
  }
  return model satisfies PeopleMaskModel
}

let full: ReturnType<typeof fakeModel>
let light: ReturnType<typeof fakeModel>
let picker: ModelPicker
const preloadLight = vi.fn(async () => undefined)
const step = (): void => picker.update(FRAME, STEP_MS)
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  full = fakeModel()
  light = fakeModel()
  preloadLight.mockClear()
  picker = new ModelPicker(full, light, preloadLight)
})

/** The large model running, after the light one. */
const startFull = (): void => {
  picker.start()
  light.show()
  step()
  full.show()
  step()
}

describe('ModelPicker: the first outlines', () => {
  it('are the light model\'s, and the large one downloads only once that is ready', () => {
    picker.start()
    step()
    expect([light.start.mock.calls.length, full.start.mock.calls.length]).toEqual([1, 0])
    light.show()
    step()
    expect([picker.getState().status, picker.getLatest()]).toEqual(['ready', light.latest])
    expect(full.start).toHaveBeenCalledOnce()
    // The large one is still coming, which is nothing Auto quality has to wait for.
    expect([picker.isLight(), picker.isSwitching(), picker.canLighten()]).toEqual([true, false, false])
  })

  it('give way to the large model once it has one, and then the light one is let go', () => {
    startFull()
    expect(picker.getLatest()).toBe(full.latest)
    expect(light.stop).toHaveBeenCalledOnce()
    expect([picker.isLight(), picker.canLighten()]).toEqual([false, true])
  })

  it('never step back to an older picture: the one on show waits until the large model has caught up', () => {
    picker.start()
    light.show(100)
    step()
    full.show(60)
    light.update.mockClear()
    step()
    expect(picker.getLatest()).toBe(light.latest)
    expect(light.update).not.toHaveBeenCalled()
    expect(light.idle).toHaveBeenCalled()
    full.show(100)
    step()
    expect(picker.getLatest()).toBe(full.latest)
  })

  it('are whichever comes first when the large model is here from an earlier visit', async () => {
    full.isDownloaded.mockResolvedValue(true)
    picker.start()
    await flush()
    step()
    expect(full.start).toHaveBeenCalledOnce()
    full.state = { status: 'ready' }
    expect(picker.getState().status).toBe('ready')
    full.show()
    step()
    expect(picker.getLatest()).toBe(full.latest)
  })

  it('stay the light model\'s when the large one cannot run', () => {
    picker.start()
    light.show()
    step()
    full.fail()
    step()
    step()
    expect(picker.getLatest()).toBe(light.latest)
    expect(full.start).toHaveBeenCalledOnce()
  })

  it('come from the large model when the light one fails', () => {
    picker.start()
    light.fail()
    expect(picker.getState().status).toBe('loading')
    full.show()
    step()
    expect(picker.getLatest()).toBe(full.latest)
    expect(picker.canLighten()).toBe(false)
  })

  it('say why when neither runs', () => {
    picker.start()
    light.fail()
    step()
    full.fail()
    expect(picker.getState().status).toBe('failed')
  })
})

describe('ModelPicker: going back to the light model', () => {
  it('keeps the large model on screen until the light one has an outline', () => {
    startFull()
    picker.lighten()
    step()
    expect([picker.getLatest(), picker.isSwitching(), picker.canLighten()]).toEqual([full.latest, true, false])
    light.show()
    step()
    expect(picker.getLatest()).toBe(light.latest)
    expect(full.stop).toHaveBeenCalledOnce()
    expect([picker.isSwitching(), picker.isLight()]).toEqual([false, true])
  })

  it('is at once when the large one stops working', () => {
    startFull()
    full.fail()
    expect(picker.getState().status).toBe('loading')
    light.show()
    step()
    expect(picker.getLatest()).toBe(light.latest)
  })

  it('lasts after a slow stretch, also when the regions are off and on again', () => {
    startFull()
    picker.lighten()
    step()
    light.show()
    step()
    picker.stop()
    picker.start()
    light.show()
    step()
    step()
    expect(full.start).toHaveBeenCalledOnce()
  })

  it('does not happen when the light one fails, and is not tried again', () => {
    startFull()
    picker.lighten()
    step()
    light.fail()
    step()
    step()
    expect(picker.getLatest()).toBe(full.latest)
    expect(light.start).toHaveBeenCalledTimes(2)
    expect([picker.isSwitching(), picker.canLighten()]).toEqual([false, false])
  })

  it('lasts as long as it is preferred', () => {
    startFull()
    picker.preferLight(true)
    step()
    light.show()
    step()
    expect(picker.isLight()).toBe(true)
    picker.preferLight(false)
    step()
    expect(picker.getLatest()).toBe(light.latest)
    full.show()
    step()
    expect([picker.isLight(), picker.getLatest()]).toEqual([false, full.latest])
  })

  it('is dropped when it is no longer wanted before it is done', () => {
    startFull()
    picker.preferLight(true)
    step()
    picker.preferLight(false)
    step()
    expect(light.stop).toHaveBeenCalledTimes(2)
    expect([picker.isSwitching(), picker.getLatest()]).toEqual([false, full.latest])
  })
})

describe('ModelPicker: trying the large model again', () => {
  // The model's own warm-up, before its rate is known.
  const WARM_UP_MS = 3000
  let clock = 0

  beforeEach(() => {
    clock = 0
  })

  /** Pictures for this long, one a step. A model that is looking makes a mask of every `fullEvery`th (or every one, for the light model). */
  const watch = (ms: number, fullEvery = 2): void => {
    for (let passed = 0; passed < ms; passed += STEP_MS) {
      clock += STEP_MS
      const [fullSeen, lightSeen] = [full.update.mock.calls.length, light.update.mock.calls.length]
      picker.update(FRAME, STEP_MS, clock)
      const index = Math.round(clock / STEP_MS)
      if (full.update.mock.calls.length > fullSeen && full.state.status !== 'idle' && index % fullEvery === 0) full.show(clock)
      if (light.update.mock.calls.length > lightSeen && light.state.status !== 'idle') light.show(clock)
    }
  }

  /** The light model in use, after the large one was too slow. */
  const goLight = (): void => {
    startFull()
    picker.lighten()
    step()
    light.show()
    step()
  }

  it('starts it out of sight after the wait, and changes over once it has kept up', () => {
    goLight()
    watch(PEOPLE_RETRY_BASE_MS - 100)
    expect([full.start.mock.calls.length, picker.isTrying()]).toEqual([1, false])
    watch(200)
    expect([full.start.mock.calls.length, picker.isTrying(), picker.isLight()]).toEqual([2, true, true])
    watch(WARM_UP_MS + PEOPLE_TRIAL_MS - 500)
    expect([picker.isTrying(), picker.getLatest()]).toEqual([true, light.latest])
    watch(1000)
    expect([picker.isTrying(), picker.isLight(), picker.getLatest()]).toEqual([false, false, full.latest])
  })

  it('stays light when it is still too slow, and waits twice as long for the next try', () => {
    goLight()
    watch(PEOPLE_RETRY_BASE_MS + 100, 10)
    expect(picker.isTrying()).toBe(true)
    watch(WARM_UP_MS + 500, 10)
    expect([picker.isTrying(), picker.isLight(), full.state.status]).toEqual([false, true, 'idle'])
    watch(PEOPLE_RETRY_BASE_MS * 2 - 1500, 10)
    expect(full.start).toHaveBeenCalledTimes(2)
    watch(2000, 10)
    expect(full.start).toHaveBeenCalledTimes(3)
  })

  it('waits the first wait again once it has held', () => {
    goLight()
    watch(PEOPLE_RETRY_BASE_MS + WARM_UP_MS + PEOPLE_TRIAL_MS + 500)
    expect(picker.isLight()).toBe(false)
    watch(PEOPLE_RETRY_HOLD_MS)
    picker.lighten()
    watch(PEOPLE_RETRY_BASE_MS + 500)
    expect(picker.isTrying()).toBe(true)
  })

  it('tries at once when asked', () => {
    goLight()
    picker.tryFull()
    watch(100)
    expect(picker.isTrying()).toBe(true)
  })

  it('does not count the wait down with nothing to look at, and starts a trial over', () => {
    goLight()
    for (let passed = 0; passed < PEOPLE_RETRY_BASE_MS * 2; passed += STEP_MS) picker.idle(STEP_MS)
    watch(100)
    expect(full.start).toHaveBeenCalledOnce()
    watch(PEOPLE_RETRY_BASE_MS)
    expect(picker.isTrying()).toBe(true)
    picker.update(null, STEP_MS)
    expect([picker.isTrying(), full.state.status]).toEqual([false, 'idle'])
    watch(100)
    expect(picker.isTrying()).toBe(true)
  })

  it('leaves the light model be while that is preferred', () => {
    goLight()
    picker.preferLight(true)
    watch(PEOPLE_RETRY_BASE_MS + 1000)
    expect(full.start).toHaveBeenCalledOnce()
    picker.preferLight(false)
    watch(100)
    expect(picker.isTrying()).toBe(true)
  })

  it('starts one that failed again when the failure can clear', () => {
    startFull()
    full.fail('download')
    step()
    light.show()
    watch(PEOPLE_RETRY_BASE_MS + 100)
    expect([full.start.mock.calls.length, picker.isTrying()]).toEqual([2, false])
    full.show(clock)
    watch(100)
    expect(picker.isLight()).toBe(false)
  })

  it('never starts one that cannot run here again', () => {
    startFull()
    full.fail('no-webgpu')
    step()
    light.show()
    watch(PEOPLE_RETRY_BASE_MS * 20)
    expect(full.start).toHaveBeenCalledOnce()
  })
})

describe('ModelPicker: downloading ahead of time', () => {
  it('gets the light model first, then the large one', async () => {
    let finish = (): void => undefined
    preloadLight.mockImplementationOnce(() => new Promise((resolve) => {
      finish = () => resolve(undefined)
    }))
    picker.preload()
    await flush()
    expect(preloadLight).toHaveBeenCalledOnce()
    expect(full.preload).not.toHaveBeenCalled()
    finish()
    await flush()
    expect(full.preload).toHaveBeenCalledOnce()
  })

  it('leaves out the light model where the large one is here already', async () => {
    full.isDownloaded.mockResolvedValue(true)
    picker.preload()
    await flush()
    expect(preloadLight).not.toHaveBeenCalled()
    expect(full.preload).toHaveBeenCalledOnce()
  })

  it('does nothing once a region is in use, which gets both by itself', async () => {
    picker.start()
    picker.preload()
    await flush()
    expect([preloadLight.mock.calls.length, full.preload.mock.calls.length]).toEqual([0, 0])
  })

  it('leaves out the large model where the light one is preferred', async () => {
    picker.preferLight(true)
    picker.preload()
    await flush()
    expect(preloadLight).toHaveBeenCalledOnce()
    expect(full.preload).not.toHaveBeenCalled()
  })
})
