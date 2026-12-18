import { describe, expect, it } from 'vitest'

import { guardFileDrops } from './fileDropGuard'

const drag = (type: string, types: string[]): Event => {
  const event = new Event(type, { cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: { types } })
  return event
}

describe('guardFileDrops', () => {
  it('cancels dragover and drop that carry files', () => {
    const target = new EventTarget()
    guardFileDrops(target)
    const over = drag('dragover', ['Files'])
    const drop = drag('drop', ['text/plain', 'Files'])
    target.dispatchEvent(over)
    target.dispatchEvent(drop)
    expect(over.defaultPrevented).toBe(true)
    expect(drop.defaultPrevented).toBe(true)
  })

  it('leaves other drags alone', () => {
    const target = new EventTarget()
    guardFileDrops(target)
    const drop = drag('drop', ['text/plain'])
    target.dispatchEvent(drop)
    expect(drop.defaultPrevented).toBe(false)
  })

  it('stops after cleanup', () => {
    const target = new EventTarget()
    guardFileDrops(target)()
    const drop = drag('drop', ['Files'])
    target.dispatchEvent(drop)
    expect(drop.defaultPrevented).toBe(false)
  })
})
