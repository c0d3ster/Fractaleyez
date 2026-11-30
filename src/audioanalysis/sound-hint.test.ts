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

  it('restarts the text when the hint turns blocked', () => {
    const { prompt } = setup()
    prompt.set('tap')
    vi.advanceTimersByTime(3000)
    prompt.set('blocked')
    expect(prompt.get()).toEqual({ hint: 'blocked', mode: 'text' })
    vi.advanceTimersByTime(HINT_TEXT_MS - 1)
    expect(prompt.get().mode).toBe('text')
    vi.advanceTimersByTime(1)
    expect(prompt.get()).toEqual({ hint: 'blocked', mode: 'icon' })
  })

  it('asks for the sound again on a press of the tap text and shrinks to the icon at once', () => {
    const { prompt, retry } = setup()
    prompt.set('tap')
    prompt.press()
    expect(retry).toHaveBeenCalledOnce()
    expect(prompt.get()).toEqual({ hint: 'tap', mode: 'icon' })
  })

  it('shows the tap text again when the microphone stops being blocked, so a press can prompt', () => {
    const { prompt } = setup()
    prompt.set('blocked')
    vi.advanceTimersByTime(HINT_TEXT_MS)
    expect(prompt.get()).toEqual({ hint: 'blocked', mode: 'icon' })
    // The site's setting reset from block to ask (Permissions API onchange): the lifecycle sends 'tap'.
    prompt.set('tap')
    expect(prompt.get()).toEqual({ hint: 'tap', mode: 'text' })
    vi.advanceTimersByTime(HINT_TEXT_MS)
    expect(prompt.get()).toEqual({ hint: 'tap', mode: 'icon' })
  })

  it('shows the answer of a press that asked for the microphone: the tap text for a dismissed prompt, the blocked text for a refusal', () => {
    const { prompt, retry } = setup()
    retry.mockReturnValue(true)
    prompt.set('tap')
    vi.advanceTimersByTime(HINT_TEXT_MS)
    prompt.press()
    expect(prompt.get()).toEqual({ hint: 'tap', mode: 'icon' })
    // Dismissed: the lifecycle sets the same hint again once answered.
    prompt.set('tap')
    expect(prompt.get()).toEqual({ hint: 'tap', mode: 'text' })
    vi.advanceTimersByTime(HINT_TEXT_MS)
    prompt.press()
    prompt.set('blocked')
    expect(prompt.get()).toEqual({ hint: 'blocked', mode: 'text' })
  })

  it('hides the hint when a press that asked gets the microphone', () => {
    const { prompt, retry } = setup()
    retry.mockReturnValue(true)
    prompt.set('tap')
    vi.advanceTimersByTime(HINT_TEXT_MS)
    prompt.press()
    prompt.set(null)
    expect(prompt.get()).toEqual({ hint: null, mode: null })
  })

  it('asks again on a press of the icon and stays an icon while a retry that did not ask keeps failing', () => {
    const { prompt, retry } = setup()
    prompt.set('tap')
    vi.advanceTimersByTime(HINT_TEXT_MS)
    prompt.press()
    expect(retry).toHaveBeenCalledOnce()
    prompt.set('tap')
    expect(prompt.get()).toEqual({ hint: 'tap', mode: 'icon' })
    vi.advanceTimersByTime(HINT_TEXT_MS * 2)
    expect(prompt.get().mode).toBe('icon')
  })

  it('shows the blocked text again on every press while blocked, still asking in the same press', () => {
    const { prompt, retry } = setup()
    prompt.set('blocked')
    vi.advanceTimersByTime(HINT_TEXT_MS)
    expect(prompt.get().mode).toBe('icon')
    prompt.press()
    expect(retry).toHaveBeenCalledOnce()
    expect(prompt.get()).toEqual({ hint: 'blocked', mode: 'text' })
    vi.advanceTimersByTime(HINT_TEXT_MS)
    expect(prompt.get().mode).toBe('icon')
    // A retry after a press that ends blocked again keeps the hint; the next press brings the text back.
    prompt.set('blocked')
    expect(prompt.get().mode).toBe('icon')
    prompt.press()
    expect(prompt.get().mode).toBe('text')
  })

  it('shows the blocked text when a press of the tap icon turns out blocked', () => {
    const { prompt } = setup()
    prompt.set('tap')
    vi.advanceTimersByTime(HINT_TEXT_MS)
    prompt.press()
    prompt.set('blocked')
    expect(prompt.get()).toEqual({ hint: 'blocked', mode: 'text' })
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
