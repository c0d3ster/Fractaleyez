import { describe, expect, it } from 'vitest'

import { ALL_EFFECT_KEYS, EFFECT_KEYS } from './effects'
import { HOTKEYS, HotkeyAction, nextEffectValue, readHotkey } from './hotkeys'

const press = (key: string, extra: Partial<KeyboardEvent> = {}, focusedTag?: string): HotkeyAction | null =>
  readHotkey({ key, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...extra }, focusedTag)

describe('hotkeys', () => {
  it('gives no key two things to do', () => {
    const keys = HOTKEYS.map(({ key }) => key)
    expect(new Set(keys).size).toBe(keys.length)
    keys.forEach((key) => expect(key).toBe(key.toLowerCase()))
  })

  it('has one key per thing', () => {
    const actions = HOTKEYS.map(({ action }) => JSON.stringify(action))
    expect(new Set(actions).size).toBe(actions.length)
  })

  it('toggles the layers and the camera', () => {
    expect(press('a')).toEqual({ type: 'layer', layer: 'fractal' })
    expect(press('z')).toEqual({ type: 'layer', layer: 'orbit' })
    expect(press('g')).toEqual({ type: 'layer', layer: 'logo' })
    expect(press('v')).toEqual({ type: 'layer', layer: 'video' })
    expect(press('c')).toEqual({ type: 'camera' })
  })

  it('runs Q to U through the effects in the order the Effects section lists them', () => {
    expect([...'qwertyu'].map((key) => press(key))).toEqual(ALL_EFFECT_KEYS.map((effect) => ({ type: 'effect', effect })))
    expect(ALL_EFFECT_KEYS).toEqual(['kaleidoscope', 'wobWob', 'switcheroo', 'colorShift', 'glow', 'cyclone', 'shockwave'])
    expect(EFFECT_KEYS).toEqual(ALL_EFFECT_KEYS.slice(1))
  })

  it('opens the expanded config with M and the sidebar with N', () => {
    expect(press('m')).toEqual({ type: 'configWindow' })
    expect(press('n')).toEqual({ type: 'sidebar' })
  })

  it('leaves the keys of layers that do not exist yet, and the old O and L, alone', () => {
    ;[...'sxfol'].forEach((key) => expect(press(key)).toBeNull())
  })

  it('works with Caps Lock on, but not for repeats, browser shortcuts or typing', () => {
    expect(press('A')).toEqual({ type: 'layer', layer: 'fractal' })
    expect(press('a', { repeat: true })).toBeNull()
    expect(press('c', { ctrlKey: true })).toBeNull()
    expect(press('n', { metaKey: true })).toBeNull()
    expect(press('e', { altKey: true })).toBeNull()
    ;['INPUT', 'TEXTAREA', 'SELECT'].forEach((tag) => expect(press('e', {}, tag)).toBeNull())
    expect(press('e', {}, 'BUTTON')).not.toBeNull()
  })

  it('toggles an effect from what is on screen: the Auto ghost when there is one, else the stored value', () => {
    expect(nextEffectValue(false, null)).toBe(true)
    expect(nextEffectValue(true, null)).toBe(false)
    expect(nextEffectValue(false, true)).toBe(false)
    expect(nextEffectValue(true, false)).toBe(true)
    expect(nextEffectValue(true, 3)).toBe(false)
  })
})
