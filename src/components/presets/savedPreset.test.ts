import { describe, expect, it } from 'vitest'

import { pageOf, savedPreset } from './savedPreset'

const preset = (id: string, isOwn = false, updatedAt: string | null = '2026-12-01'): { id: string; name: string; isOwn: boolean; updatedAt: string | null } => ({ id, name: id, isOwn, updatedAt })
const builtIn = [preset('a'), preset('b')]

describe('savedPreset', () => {
  it('is the one preset of the viewer that is new in the list', () => {
    const mine = preset('mine', true)
    expect(savedPreset(builtIn, [...builtIn, mine])).toBe(mine)
  })

  it('is the one whose save time moved, for a save over an existing preset', () => {
    const before = [...builtIn, preset('mine', true, '2026-12-01')]
    const again = preset('mine', true, '2026-12-27')
    expect(savedPreset(before, [...builtIn, again])).toBe(again)
  })

  it('is none for the first list, and for one that did not change', () => {
    const list = [...builtIn, preset('mine', true)]
    expect(savedPreset(null, list)).toBeNull()
    expect(savedPreset([], list)).toBeNull()
    expect(savedPreset(list, [...list])).toBeNull()
  })

  it('is none when several of the viewer\'s presets arrive at once, as on signing in', () => {
    expect(savedPreset(builtIn, [...builtIn, preset('one', true), preset('two', true)])).toBeNull()
  })

  it('is none for a delete, and for a change to a preset that is not the viewer\'s', () => {
    const before = [...builtIn, preset('mine', true)]
    expect(savedPreset(before, builtIn)).toBeNull()
    expect(savedPreset(builtIn, [preset('a', false, '2026-12-27'), preset('b'), preset('c')])).toBeNull()
  })
})

describe('pageOf', () => {
  it('is the page that holds an item', () => {
    expect([0, 8, 9, 17, 18].map((index) => pageOf(index, 9))).toEqual([0, 0, 1, 1, 2])
    expect(pageOf(17, 18)).toBe(0)
    expect(pageOf(-1, 9)).toBe(0)
  })
})
