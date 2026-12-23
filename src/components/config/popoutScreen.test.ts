import { describe, expect, it } from 'vitest'

import { pickPopoutScreen } from './popoutScreen'

// Three monitors in a row: a 1920x1080 on the left, the laptop panel in the middle, a 2560x1440 on the right.
const leftMonitor = { name: 'left', left: -1920, top: 286, width: 1920, height: 1080 }
const laptop = { name: 'laptop', left: 0, top: 0, width: 1707, height: 1067 }
const rightMonitor = { name: 'right', left: 1707, top: 59, width: 2560, height: 1440 }

describe('pickPopoutScreen', () => {
  it('picks the laptop screen from the right monitor, though the left monitor is listed first', () => {
    expect(pickPopoutScreen(rightMonitor, [leftMonitor, laptop, rightMonitor])).toBe(laptop)
  })

  it('picks the laptop screen from the left monitor', () => {
    expect(pickPopoutScreen(leftMonitor, [laptop, rightMonitor, leftMonitor])).toBe(laptop)
  })

  it('picks the left neighbor of the middle screen when the visualizer is on it', () => {
    expect(pickPopoutScreen(laptop, [leftMonitor, laptop, rightMonitor])).toBe(leftMonitor)
  })

  // The laptop on the left, a 1920x1080 in the middle, a 4K TV at 300% scaling on the right (only 1280 wide in CSS pixels).
  describe('with a small scaled screen on the right', () => {
    const middle = { name: 'middle', left: 1707, top: 347, width: 1920, height: 1080 }
    const tv = { name: 'tv', left: 3627, top: 300, width: 1280, height: 720 }
    const screens = [laptop, middle, tv]

    it('picks the laptop from the middle screen, though the center of the TV is nearer', () => {
      expect(pickPopoutScreen(middle, screens)).toBe(laptop)
    })

    it('picks the middle screen from the TV', () => {
      expect(pickPopoutScreen(tv, screens)).toBe(middle)
    })

    it('picks the screen to the right from the leftmost one', () => {
      expect(pickPopoutScreen(laptop, screens)).toBe(middle)
    })
  })

  it('stays on a direct neighbor from each of four screens in a row', () => {
    const tv = { name: 'tv', left: 4267, top: 300, width: 1280, height: 720 }
    const screens = [laptop, leftMonitor, rightMonitor, tv]
    expect(pickPopoutScreen(leftMonitor, screens)).toBe(laptop)
    expect(pickPopoutScreen(laptop, screens)).toBe(leftMonitor)
    expect(pickPopoutScreen(rightMonitor, screens)).toBe(laptop)
    expect(pickPopoutScreen(tv, screens)).toBe(rightMonitor)
  })

  it('has nothing to pick with one screen', () => {
    expect(pickPopoutScreen(laptop, [laptop])).toBeUndefined()
  })

  it('goes to the screen listed first on a tie', () => {
    const a = { left: -1000, top: 0, width: 1000, height: 1000 }
    const b = { left: 1000, top: 0, width: 1000, height: 1000 }
    const middle = { left: 0, top: 0, width: 1000, height: 1000 }
    expect(pickPopoutScreen(middle, [a, b, middle])).toBe(a)
  })
})
