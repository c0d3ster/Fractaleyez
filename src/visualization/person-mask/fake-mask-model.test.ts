import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FakeMaskModel } from './fake-mask-model'
import type { CameraFrame } from './person-mask-source'

describe('FakeMaskModel', () => {
  class FakeVideoFrame {
    isClosed = false
    close = (): void => {
      this.isClosed = true
    }
  }
  const video = {} as unknown as CameraFrame

  beforeEach(() => vi.stubGlobal('VideoFrame', FakeVideoFrame))
  afterEach(() => vi.unstubAllGlobals())

  it('is ready at once, and makes one mask per new picture', () => {
    const model = new FakeMaskModel()
    model.start()
    expect(model.getState()).toEqual({ status: 'ready' })
    model.update(video, 16, 100)
    const first = model.getLatest()
    expect(first?.takenFrom).toBe(video)
    expect(first?.hasPeople).toBe(true)
    model.update(video, 16, 100)
    expect(model.getLatest()).toBe(first)
    model.update(video, 16, 133)
    expect(model.getLatest()).not.toBe(first)
    // The copy of the picture that is no longer shown is let go.
    expect((first?.frame as unknown as FakeVideoFrame).isClosed).toBe(true)
  })

  it('pretends to download first when asked to, reporting how far it is', () => {
    const model = new FakeMaskModel(1000)
    model.start()
    model.idle(250)
    expect(model.getState()).toEqual({ status: 'loading', loaded: 250, total: 1000 })
    model.update(video, 250, 100)
    expect(model.getLatest()).toBeNull()
    model.idle(600)
    expect(model.getState()).toEqual({ status: 'ready' })
    model.update(video, 16, 133)
    expect(model.getLatest()).not.toBeNull()
  })

  it('drops its mask with no picture, and everything when stopped', () => {
    const model = new FakeMaskModel()
    model.start()
    model.update(video, 16, 100)
    model.update(null, 16)
    expect(model.getLatest()).toBeNull()
    model.update(video, 16, 133)
    model.stop()
    expect(model.getLatest()).toBeNull()
    expect(model.getState()).toEqual({ status: 'idle' })
  })
})
