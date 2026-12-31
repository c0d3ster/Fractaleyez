import { afterEach, describe, expect, it, vi } from 'vitest'

import { logoHeading, userHeading } from '../../config/heading'
import { isKeepingPresetLoad } from '../../config/presetLoads'
import type { ConfigSnapshot } from '../config/context/ConfigProvider'
import { revertInPlace } from './revertInPlace'

describe('revertInPlace', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  it('puts the config and its fractal shape back with the view as it is now, keeping a pending load', () => {
    vi.stubGlobal('window', { config: { layers: { order: ['logo'] } }, getVirtualCameraPosition: () => ({ x: 3, y: 4 }), getManualShape: () => null })
    const shape = { re: 0.1, im: 0.2 }
    userHeading.set(2)
    logoHeading.set(1)
    const look = { presetId: 'before', start: { camera: { x: 0, y: 0 }, bearing: 0, logoBearing: 0, shape } } as ConfigSnapshot
    let keeping = false
    const revert = vi.fn(() => { keeping = isKeepingPresetLoad() })
    revertInPlace(look, revert)
    expect(revert).toHaveBeenCalledWith({ presetId: 'before', start: { camera: { x: 3, y: 4 }, bearing: 2, logoBearing: null, shape } })
    expect(keeping).toBe(true)
    expect(isKeepingPresetLoad()).toBe(false)
  })
})
