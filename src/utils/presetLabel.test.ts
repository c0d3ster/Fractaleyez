import { describe, it, expect } from 'vitest'
import { isNameConflict, normalizePresetName, toLabel } from './presetLabel'

describe('normalizePresetName', () => {
  it('trims and collapses internal whitespace, and changes nothing else', () => {
    expect(normalizePresetName('  My \t  Preset\n')).toBe('My Preset')
    expect(normalizePresetName('myPreset')).toBe('myPreset')
    expect(normalizePresetName('   ')).toBe('')
  })
})

describe('toLabel', () => {
  it('splits camelCase and capitalizes the first letter', () => {
    expect(toLabel('myPreset')).toBe('My Preset')
    expect(toLabel('area51Dive')).toBe('Area51 Dive')
    expect(toLabel('default')).toBe('Default')
  })

  it('keeps a number and its letter together', () => {
    expect(toLabel('@user 3D')).toBe('@user 3D')
    expect(toLabel('spin3D')).toBe('Spin3D')
  })

  it('leaves a name that already reads as a label alone', () => {
    expect(toLabel('My Preset')).toBe('My Preset')
    expect(toLabel('  My   Preset ')).toBe('My Preset')
  })

  it('handles an empty name and leaves @user as it is', () => {
    expect(toLabel('  ')).toBe('')
    expect(toLabel('@userSpin')).toBe('@user Spin')
  })
})

describe('isNameConflict', () => {
  it('tells a conflict from the overwrite question and from anything malformed', () => {
    expect(isNameConflict({ error: 'x', code: 'name_conflict' })).toBe(true)
    expect(isNameConflict({ error: 'Preset already exists', name: 'mine' })).toBe(false)
    expect(isNameConflict(undefined)).toBe(false)
  })
})
