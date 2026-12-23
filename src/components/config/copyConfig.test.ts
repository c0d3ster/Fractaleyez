import { describe, expect, it } from 'vitest'

import { isCopyShortcut } from './copyConfig'

const press = (extra: Partial<KeyboardEvent> = {}): boolean =>
  isCopyShortcut({ key: 'c', repeat: false, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...extra })

describe('isCopyShortcut', () => {
  it('is Ctrl+C or Cmd+C, with Caps Lock on too', () => {
    expect(press({ ctrlKey: true })).toBe(true)
    expect(press({ metaKey: true })).toBe(true)
    expect(press({ ctrlKey: true, key: 'C' })).toBe(true)
  })

  it('leaves C alone, which is the camera', () => {
    expect(press()).toBe(false)
  })

  it('leaves the inspector, other combinations and repeats alone', () => {
    expect(press({ ctrlKey: true, shiftKey: true })).toBe(false)
    expect(press({ ctrlKey: true, altKey: true })).toBe(false)
    expect(press({ ctrlKey: true, repeat: true })).toBe(false)
    expect(press({ ctrlKey: true, key: 'v' })).toBe(false)
  })
})
