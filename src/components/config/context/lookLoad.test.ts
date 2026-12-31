import { describe, expect, it } from 'vitest'

import { LookLoad } from './lookLoad'

describe('LookLoad', () => {
  it('loads on a page the visitor has not touched, as after a sign-up redirect, or pressed without changing anything', () => {
    const load = new LookLoad()
    expect(load.allows('boot')).toBe(true)
    load.note(() => 'boot')
    expect(load.allows('boot')).toBe(true)
  })

  it('leaves a newer look alone', () => {
    const load = new LookLoad()
    load.note(() => 'boot')
    load.note(() => 'newer')
    expect(load.allows('newer')).toBe(false)
  })

  it('goes by the look as it was last kept or saved', () => {
    const load = new LookLoad()
    load.note(() => 'boot')
    load.mark('tour')
    expect(load.allows('tour')).toBe(true)
    expect(load.allows('newer')).toBe(false)
  })
})
