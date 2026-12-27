import { describe, expect, it } from 'vitest'

import { maskReadoutLines } from './mask-readout'

const stats = (p50: number) => ({ n: 1, mean: p50, p50, p95: p50, p99: p50, max: p50 })
const reading = { phase: 'on', message: null, elapsedMs: 5000, fps: 28.4, quality: 'saver', model: 'light' }

describe('maskReadoutLines', () => {
  it('gives the rate over the time it was counted, and the middle times', () => {
    const summary = { counters: { 'people.masks': 16 }, latencies: { 'people.model': stats(280.4), 'people.lag': stats(410) } }
    expect(maskReadoutLines({ ...reading, summary })).toEqual([
      'Masks a second: 3.2', 'Model: light, each mask 280 ms', 'Picture is behind by: 410 ms', 'Visuals: 28 fps, saver', 'People: on',
    ])
  })

  it('says why there are none', () => {
    const lines = maskReadoutLines({ ...reading, phase: 'failed', message: 'No model', summary: { counters: {}, latencies: {} } })
    expect(lines).toEqual(expect.arrayContaining(['Masks a second: 0.0', 'Model: light, each mask -', 'People: No model']))
  })
})
