import { describe, expect, it } from 'vitest'

import { ANALYSIS_SHOWN_DEFAULT, readAnalysisShown, writeAnalysisShown } from './storedAnalysisShown'

const storageOf = (): Pick<Storage, 'getItem' | 'setItem'> & { items: Map<string, string> } => {
  const items = new Map<string, string>()
  return { items, getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value) }
}
const broken: Pick<Storage, 'getItem' | 'setItem'> = {
  getItem: () => { throw new Error('blocked') },
  setItem: () => { throw new Error('blocked') },
}

describe('the audio analysis switch', () => {
  it('starts on in the expanded config and off in the sidebar and on a phone', () => {
    expect(ANALYSIS_SHOWN_DEFAULT).toEqual({ expanded: true, sidebar: false, mobile: false })
    const storage = storageOf()
    expect([readAnalysisShown('expanded', storage), readAnalysisShown('sidebar', storage), readAnalysisShown('mobile', storage)]).toEqual([true, false, false])
  })

  it('remembers the pick in each place on its own', () => {
    const storage = storageOf()
    writeAnalysisShown('sidebar', true, storage)
    writeAnalysisShown('expanded', false, storage)
    expect([readAnalysisShown('expanded', storage), readAnalysisShown('sidebar', storage), readAnalysisShown('mobile', storage)]).toEqual([false, true, false])
  })

  it('falls back to the default for a value it does not know, and when storage is blocked', () => {
    const storage = storageOf()
    storage.items.set('showAudioAnalysis.mobile', 'yes please')
    expect(readAnalysisShown('mobile', storage)).toBe(false)
    expect(readAnalysisShown('expanded', broken)).toBe(true)
    expect(() => writeAnalysisShown('sidebar', true, broken)).not.toThrow()
  })
})
