import { describe, expect, it, vi } from 'vitest'

import { askedSubTab, forgetSubTab, showSubTab, subscribeShowSubTab } from './subTabBus'

describe('the sub-tab bus', () => {
  it('tells the controls on the page, and keeps the request for those that mount later', () => {
    const listener = vi.fn()
    const stop = subscribeShowSubTab(listener)
    showSubTab('orbit', 'sprites')
    stop()
    showSubTab('logo', 'image')
    expect(listener.mock.calls).toEqual([['orbit', 'sprites']])
    expect(askedSubTab('orbit')).toBe('sprites')
    expect(askedSubTab('video')).toBeNull()
    forgetSubTab('orbit')
    expect(askedSubTab('orbit')).toBeNull()
  })
})
