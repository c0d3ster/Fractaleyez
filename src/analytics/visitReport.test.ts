import { describe, expect, it } from 'vitest'

import type { AnalyticsEvent } from './trackEvent'
import { lookTime, type VisitFrame, VisitReport } from './visitReport'

const setUp = () => {
  const tracked: AnalyticsEvent[] = []
  const report = new VisitReport({
    track: (event) => tracked.push(event),
    lookAt: () => 2500,
    quality: () => ({ tier: 'balanced', isAuto: true }),
    device: 'desktop',
  })
  let now = 0
  /** Runs for `seconds`, with a beat every half second unless told otherwise. */
  const run = (seconds: number, { hasBeats = true, ...frame }: Partial<VisitFrame> & { hasBeats?: boolean } = {}): void => {
    let lastBeatAt = frame.lastBeatAt ?? null
    for (let i = 0; i < seconds * 10; i++) {
      now += 100
      if (hasBeats) lastBeatAt = Math.floor(now / 500)
      report.frame({ deltaMs: 100, isSoundStarted: true, hasHeardSound: true, ...frame, lastBeatAt })
    }
  }
  const listened = (): number[] => tracked.flatMap((event) => (event.name === 'Listened' ? [event.minutes] : []))
  const visits = (): AnalyticsEvent[] => tracked.filter(({ name }) => name === 'Visit')
  return { tracked, run, listened, visits }
}

describe('VisitReport', () => {
  it('reports the minutes listened as they are reached, each once', () => {
    const { run, listened } = setUp()
    run(59)
    expect(listened()).toEqual([])
    run(2)
    expect(listened()).toEqual([1])
    run(60 * 40)
    expect(listened()).toEqual([1, 5, 15, 30])
  })

  it('counts no time without beats, past a short gap', () => {
    const { run, listened } = setUp()
    run(40)
    run(600, { hasBeats: false, lastBeatAt: 80 })
    expect(listened()).toEqual([])
    run(20)
    expect(listened()).toEqual([1])
  })

  it('describes the visit once', () => {
    const { run, visits } = setUp()
    run(200)
    expect(visits()).toEqual([{ name: 'Visit', look: '2 to 4 s', tier: 'balanced', quality: 'auto', device: 'desktop', heard: 'beats' }])
  })

  it('tells a silent microphone from sound without a beat', () => {
    const silent = setUp()
    silent.run(61, { hasBeats: false, hasHeardSound: false })
    expect(silent.visits()).toMatchObject([{ heard: 'nothing' }])
    const noise = setUp()
    noise.run(61, { hasBeats: false })
    expect(noise.visits()).toMatchObject([{ heard: 'sound' }])
  })

  it('counts nothing before the sound has started', () => {
    const { run, tracked } = setUp()
    run(300, { isSoundStarted: false })
    expect(tracked).toEqual([])
  })
})

describe('lookTime', () => {
  it('puts the time in steps', () => {
    expect([null, 0, 2000, 7999, 8000].map(lookTime)).toEqual(['never', 'under 2 s', '2 to 4 s', '4 to 8 s', 'over 8 s'])
  })
})
