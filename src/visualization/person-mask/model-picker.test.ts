import { beforeEach, describe, expect, it, vi } from 'vitest'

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
    /** Finishes loading, and has an outline. */
    show: () => {
      model.state = { status: 'ready' }
      model.latest = Object.create(null)
    },
    fail: () => {
      model.state = { status: 'failed', reason: 'no-webgpu', message: '' }
      model.latest = null
    },
  }
  return model satisfies PeopleMaskModel
}

let full: ReturnType<typeof fakeModel>
let light: ReturnType<typeof fakeModel>
let picker: ModelPicker
const step = (): void => picker.update(FRAME, STEP_MS)

beforeEach(() => {
  full = fakeModel()
  light = fakeModel()
  picker = new ModelPicker(full, light)
})

/** The large model, running. */
const startFull = (): void => {
  picker.start()
  full.show()
  step()
}

describe('ModelPicker', () => {
  it('starts the large model, and leaves the light one alone', () => {
    startFull()
    expect(picker.getLatest()).toBe(full.latest)
    expect(light.start).not.toHaveBeenCalled()
    expect([picker.isLight(), picker.canLighten()]).toEqual([false, true])
  })

  it('goes to the light model at once when the large one cannot run', () => {
    picker.start()
    full.fail()
    expect(picker.getState().status).toBe('loading')
    expect(light.start).toHaveBeenCalledOnce()
    light.show()
    step()
    expect(picker.getLatest()).toBe(light.latest)
  })

  it('keeps the large model on screen until the light one has an outline', () => {
    startFull()
    picker.lighten()
    step()
    expect([picker.getLatest(), picker.isSwitching(), picker.canLighten()]).toEqual([full.latest, true, false])
    expect(light.update).toHaveBeenLastCalledWith(FRAME, STEP_MS, undefined)
    light.state = { status: 'ready' }
    step()
    expect(picker.getLatest()).toBe(full.latest)
    light.show()
    step()
    expect(picker.getLatest()).toBe(light.latest)
    expect(full.stop).toHaveBeenCalledOnce()
    expect([picker.isSwitching(), picker.isLight()]).toEqual([false, true])
  })

  it('stays on the light model after a slow stretch, also when the regions are off and on again', () => {
    startFull()
    picker.lighten()
    step()
    light.show()
    step()
    picker.stop()
    picker.start()
    expect(light.start).toHaveBeenCalledTimes(2)
    expect(full.start).toHaveBeenCalledOnce()
  })

  it('stays on the large model when the light one fails, and does not try it again', () => {
    startFull()
    picker.lighten()
    step()
    light.fail()
    step()
    step()
    expect(picker.getLatest()).toBe(full.latest)
    expect(light.start).toHaveBeenCalledOnce()
    expect([picker.isSwitching(), picker.canLighten()]).toEqual([false, false])
  })

  it('says why when neither runs', () => {
    picker.start()
    full.fail()
    step()
    light.fail()
    expect(picker.getState().status).toBe('failed')
  })

  it('uses the light model only for as long as it is preferred', () => {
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
    expect(light.stop).toHaveBeenCalledOnce()
  })

  it('drops a change that is no longer wanted before it is done', () => {
    startFull()
    picker.preferLight(true)
    step()
    picker.preferLight(false)
    step()
    expect(light.stop).toHaveBeenCalledOnce()
    expect([picker.isSwitching(), picker.getLatest()]).toEqual([false, full.latest])
  })

  it('does not download the large model ahead of time where the light one is preferred', () => {
    picker.preferLight(true)
    picker.preload()
    expect(full.preload).not.toHaveBeenCalled()
    picker.preferLight(false)
    picker.preload()
    expect(full.preload).toHaveBeenCalledOnce()
  })
})
