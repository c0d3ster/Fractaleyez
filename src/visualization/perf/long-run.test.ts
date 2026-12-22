import { describe, expect, it } from 'vitest'

import { LongRunLog } from './long-run'

const MINUTE = 60_000
const READ_MS = 5000

/** Runs a log with a reading every 5 s. `at` gives the mask rate and heap at a minute. */
const run = (minutes: number, at: (minute: number) => { rate: number; heapBytes: number | null }): LongRunLog => {
  const log = new LongRunLog(0)
  for (let now = READ_MS; now <= minutes * MINUTE; now += READ_MS) {
    const { rate, heapBytes } = at(Math.ceil(now / MINUTE))
    log.add(now, { masks: rate * (READ_MS / 1000), heapBytes, gauges: { 'three.textures': 7 } })
  }
  return log
}

describe('LongRunLog', () => {
  it('writes a row a minute with the mean mask rate and the lowest heap', () => {
    const log = new LongRunLog(0)
    log.add(30_000, { masks: 300, heapBytes: 50e6, gauges: {} })
    log.add(45_000, { masks: 300, heapBytes: 40e6, gauges: {} })
    expect(log.report().rows).toEqual([])
    log.add(60_000, { masks: 600, heapBytes: 60e6, gauges: { 'three.textures': 7 } })
    expect(log.report().rows).toEqual([{ minute: 1, masksPerSecond: 20, heapMb: 40, gauges: { 'three.textures': 7 } }])
  })

  it('compares the end of a two hour run with its start', () => {
    const report = run(120, (minute) => ({ rate: minute > 110 ? 15 : 20, heapBytes: minute >= 120 ? 60e6 : 50e6 })).report()
    expect(report.rows).toHaveLength(120)
    expect([report.heapChange, report.maskRateChange]).toEqual([0.2, -0.25])
  })

  it('compares nothing on a short run, with no heap figure or with no masks', () => {
    expect(run(19, () => ({ rate: 20, heapBytes: 1e6 })).report()).toMatchObject({ heapChange: null, maskRateChange: null })
    expect(run(30, () => ({ rate: 0, heapBytes: null })).report()).toMatchObject({ heapChange: null, maskRateChange: null })
  })

  it('stops at a day', () => {
    expect(run(1500, () => ({ rate: 1, heapBytes: 1 })).report().rows).toHaveLength(1440)
  })
})
