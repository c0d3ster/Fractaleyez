import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { NEXT_GUARD_MS, StepAdvance } from './stepAdvance'

const pointer = (type: string, pointerId = 1): Event => Object.assign(new Event(type), { pointerId })

describe('StepAdvance', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('moves on after the wait, unless it is called off', () => {
    const advance = new StepAdvance()
    const next = vi.fn()
    advance.after(1000, next)()
    advance.after(1000, next)
    vi.advanceTimersByTime(999)
    expect(next).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('holds while a pointer is down, also one pressed before, and waits again from the release', () => {
    const advance = new StepAdvance()
    const page = new EventTarget()
    const popout = new EventTarget()
    advance.watch(page)
    advance.watch(popout)
    popout.dispatchEvent(pointer('pointerdown'))
    const next = vi.fn()
    advance.after(1000, next)
    vi.advanceTimersByTime(5000)
    expect(next).not.toHaveBeenCalled()
    popout.dispatchEvent(pointer('pointerup'))
    vi.advanceTimersByTime(999)
    expect(next).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1001)
    expect(next).toHaveBeenCalledTimes(1)
  })

  it('counts a press that is cancelled, lost with the focus or in a closed window as released', () => {
    const advance = new StepAdvance()
    const page = new EventTarget()
    const stop = advance.watch(page)
    const next = vi.fn()
    const ends = [(): boolean => page.dispatchEvent(pointer('pointercancel')), (): boolean => page.dispatchEvent(new Event('blur')), stop]
    ends.forEach((end, index) => {
      page.dispatchEvent(pointer('pointerdown'))
      advance.after(100, next)
      vi.advanceTimersByTime(500)
      expect(next).toHaveBeenCalledTimes(index)
      end()
      vi.advanceTimersByTime(200)
      expect(next).toHaveBeenCalledTimes(index + 1)
    })
  })

  it('ignores Next for a moment after moving on by itself', () => {
    const advance = new StepAdvance()
    const next = vi.fn()
    advance.press(next)
    expect(next).toHaveBeenCalledTimes(1)
    advance.after(100, () => undefined)
    vi.advanceTimersByTime(100)
    advance.press(next)
    expect(next).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(NEXT_GUARD_MS)
    advance.press(next)
    expect(next).toHaveBeenCalledTimes(2)
  })
})
