import { afterEach, describe, expect, it, vi } from 'vitest'

import { isPhone } from './isPhone'

const device = (width: number, height: number, isTouch: boolean): void => {
  vi.stubGlobal('window', { screen: { width, height }, matchMedia: () => ({ matches: isTouch }) })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('isPhone', () => {
  it.each([
    ['a phone upright', 390, 844, true, true],
    ['the same phone on its side', 932, 430, true, true],
    ['a tablet', 820, 1180, true, false],
    ['a laptop', 1920, 1200, false, false],
  ])('%s', (_, width, height, isTouch, expected) => {
    device(width, height, isTouch)
    expect(isPhone()).toBe(expected)
  })

  it('is false with no window', () => {
    expect(isPhone()).toBe(false)
  })
})
