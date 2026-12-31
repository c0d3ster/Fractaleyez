import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PreviewLock } from './previewLock'
import { PreviewTrial, TRIAL_DURATION_S } from './previewTrial'

const setUp = () => {
  let look = 'start'
  let loads = 0
  const revert = vi.fn((before: string) => { look = before })
  const trial = new PreviewTrial<string>({
    lock: new PreviewLock(),
    snapshot: () => look,
    revert,
    isPreviewedToday: () => false,
    recordPreview: () => undefined,
    loadCount: () => loads,
  })
  return {
    trial,
    revert,
    look: () => look,
    loadPreset: (next: string) => { look = next; loads++ },
    preview: (next: string) => trial.start({ key: next, name: next, show: () => { look = next } }),
  }
}

const runOut = async (): Promise<void> => { await vi.advanceTimersByTimeAsync(TRIAL_DURATION_S * 1000) }

describe('PreviewTrial, a preset loading over it', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('prompts for the next preview and puts the preset back', async () => {
    const page = setUp()
    page.preview('edge')
    page.loadPreset('preset')
    page.preview('tree')
    await runOut()
    expect(page.trial.getState().modalVisible).toBe(true)
    page.trial.dismiss()
    expect(page.revert).toHaveBeenCalledWith('preset')
    expect(page.look()).toBe('preset')
  })

  it('gives the look on screen as the one from before, without reverting to it', () => {
    const page = setUp()
    page.preview('edge')
    expect(page.trial.getLook()).toBe('start')
    page.loadPreset('preset')
    expect(page.trial.getLook()).toBe('preset')
    page.trial.dismiss()
    expect(page.revert).not.toHaveBeenCalled()
    expect(page.trial.getLook()).toBeNull()
  })
})
