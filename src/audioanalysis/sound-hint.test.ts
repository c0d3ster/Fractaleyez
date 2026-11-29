import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { HINT_TEXT_MS, createSoundPrompt } from './sound-hint'

const setup = () => {
  const prompt = createSoundPrompt()
  const retry = vi.fn()
  prompt.setRetry(retry)
  const changes = vi.fn()
  prompt.subscribe(changes)
  return { prompt, retry, changes }
}

describe('createSoundPrompt', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows nothing until the lifecycle sends a hint', () => {
    const { prompt } = setup()
    expect(prompt.get()).toEqual({ hint: null, mode: null })
  })

  it('shows the text for about four seconds, then the mute icon in its place', () => {
    const { prompt } = setup()
    prompt.set('tap')
    expect(prompt.get()).toEqual({ hint: 'tap', mode: 'text' })
    vi.advanceTimersByTime(HINT_TEXT_MS - 1)
    expect(prompt.get().mode).toBe('text')
    vi.advanceTimersByTime(1)
    expect(prompt.get()).toEqual({ hint: 'tap', mode: 'icon' })
  })

  it('does not restart the timer when the hint changes while the text is up', () => {
    const { prompt } = setup()
    prompt.set('tap')
    vi.advanceTimersByTime(3000)
    prompt.set('blocked')
    expect(prompt.get()).toEqual({ hint: 'blocked', mode: 'text' })
    vi.advanceTimersByTime(1000)
    expect(prompt.get()).toEqual({ hint: 'blocked', mode: 'icon' })
  })

  it('asks for the sound again on a press of the text and shrinks to the icon at once', () => {
    const { prompt, retry } = setup()
    prompt.set('blocked')
    prompt.press()
    expect(retry).toHaveBeenCalledOnce()
    expect(prompt.get()).toEqual({ hint: 'blocked', mode: 'icon' })
  })

  it('asks again on a press of the icon and stays an icon while the sound is off', () => {
    const { prompt, retry } = setup()
    prompt.set('tap')
    vi.advanceTimersByTime(HINT_TEXT_MS)
    prompt.press()
    expect(retry).toHaveBeenCalledOnce()
    // The retry failed as blocked: still the icon, no text again.
    prompt.set('blocked')
    expect(prompt.get()).toEqual({ hint: 'blocked', mode: 'icon' })
    vi.advanceTimersByTime(HINT_TEXT_MS * 2)
    expect(prompt.get().mode).toBe('icon')
  })

  it('hides both once the sound runs, and shows the text afresh if the sound stops later', () => {
    const { prompt } = setup()
    prompt.set('tap')
    prompt.press()
    prompt.set(null)
    expect(prompt.get()).toEqual({ hint: null, mode: null })
    prompt.set('tap')
    expect(prompt.get()).toEqual({ hint: 'tap', mode: 'text' })
  })

  it('drops the pending shrink when the sound starts while the text is up', () => {
    const { prompt, changes } = setup()
    prompt.set('tap')
    prompt.set(null)
    changes.mockClear()
    vi.advanceTimersByTime(HINT_TEXT_MS)
    expect(changes).not.toHaveBeenCalled()
    expect(prompt.get().mode).toBeNull()
  })

  it('notifies only on a change and keeps the same view object otherwise', () => {
    const { prompt, changes } = setup()
    prompt.set('tap')
    const view = prompt.get()
    prompt.set('tap')
    expect(prompt.get()).toBe(view)
    expect(changes).toHaveBeenCalledOnce()
  })
})
