import { describe, expect, it, vi } from 'vitest'

import { singleFlight } from './singleFlight'

describe('singleFlight', () => {
  it('joins the run for the same account', async () => {
    const flight = singleFlight()
    const run = vi.fn<() => Promise<void>>(async () => undefined)
    await Promise.all([flight('a', run), flight('a', run)])
    expect(run).toHaveBeenCalledTimes(1)
    await flight('a', run)
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('runs again for another account, after the one that is on, also when that one fails', async () => {
    const flight = singleFlight()
    const order: string[] = []
    const first = flight('a', async () => {
      await Promise.resolve()
      order.push('a')
      throw new Error('signed out')
    })
    const second = flight('b', async () => { order.push('b') })
    await expect(first).rejects.toThrow('signed out')
    await second
    expect(order).toEqual(['a', 'b'])
  })
})
