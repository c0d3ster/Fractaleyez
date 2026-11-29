import { describe, expect, it } from 'vitest'

import type { PresetMeta } from '../config/context/ConfigProvider'
import { presetsForViewer } from './guestPresets'

const preset = (name: string, packs: string[], label = name): PresetMeta => ({ name, label, pack: packs[0] ?? '', packs, sprite: '', isOwn: false })

const presets = [
  preset('shlump', ['Shlump']),
  preset('@user', ['@user']),
  preset('@user glow', ['Shlump', '@user'], '@user Glow'),
  preset('both', ['Shlump', '@user']),
  preset('default', []),
]

describe('presetsForViewer', () => {
  it('keeps everything for a signed-in viewer', () => {
    expect(presetsForViewer(presets, true)).toBe(presets)
  })

  it('hides the @user presets and the @user pack from a guest', () => {
    const guest = presetsForViewer(presets, false)
    expect(guest.map((p) => p.name)).toEqual(['shlump', 'both', 'default'])
    expect(guest.flatMap((p) => p.packs ?? [])).not.toContain('@user')
  })
})
