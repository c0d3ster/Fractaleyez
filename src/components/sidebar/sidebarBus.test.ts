import { describe, expect, it, vi } from 'vitest'

import { closeSidebar, openSidebar, subscribeCloseSidebar, subscribeOpenSidebar } from './sidebarBus'

describe('sidebar bus', () => {
  it('passes requests, with their section, until the listener unsubscribes', () => {
    const open = vi.fn()
    const close = vi.fn()
    const stops = [subscribeOpenSidebar(open), subscribeCloseSidebar(close)]
    openSidebar()
    openSidebar('fractal')
    closeSidebar()
    expect(open.mock.calls).toEqual([[undefined], ['fractal']])
    expect(close).toHaveBeenCalledTimes(1)
    stops.forEach((stop) => stop())
    openSidebar()
    closeSidebar()
    expect(open).toHaveBeenCalledTimes(2)
    expect(close).toHaveBeenCalledTimes(1)
  })
})
