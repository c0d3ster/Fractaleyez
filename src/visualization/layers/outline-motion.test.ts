import { describe, expect, it } from 'vitest'

import type { ContoursDirection } from '../../config/configDefaults'
import { Contours, contourSpeed, EARLY_FADE_MS, energyShare, MAX_CONTOURS, outlineGlow, reachHeights } from './outline-motion'
import { OutlineWave, WAVE_REACHES } from './outline-wave'

const REACH = 0.25

type Script = {
  /** When each beat falls, in ms, and how loud it is (0 to 1). */
  beats?: readonly { at: number; loudness?: number }[]
  /** How loud the music is, 0 to 1. */
  energy?: number
  fps?: number
  reach?: number
  direction?: ContoursDirection
}

/** Runs a scripted stretch of music through the Contours at a frame rate, a beat counting in the frame that ends at or after its time. */
const play = (contours: Contours, forMs: number, { beats = [], energy = 0, fps = 60, reach = REACH, direction = 'out' }: Script = {}, onFrame?: () => void): void => {
  const frames = Math.round((forMs * fps) / 1000)
  for (let frame = 1; frame <= frames; frame++) {
    const from = ((frame - 1) * 1000) / fps
    const to = (frame * 1000) / fps
    const beat = beats.find(({ at }) => at > from + 1e-6 && at <= to + 1e-6)
    contours.step(1000 / fps, { isBeat: beat !== undefined, loudness: beat?.loudness ?? 0.5, level: 0, energy }, reach, direction)
    onFrame?.()
  }
}

const everyMs = (gap: number, count: number, loudness = 0.5): { at: number; loudness: number }[] =>
  Array.from({ length: count }, (_, index) => ({ at: (index + 1) * gap, loudness }))

describe('Contours', () => {
  it('starts one line per beat, at the outline', () => {
    const contours = new Contours()
    play(contours, 1400, { beats: everyMs(400, 3) })
    expect(contours.count()).toBe(3)
    const offsets = contours.draw(REACH).map(({ offset }) => offset)
    // Oldest first, so furthest out first, and the newest has only just left the outline.
    expect(offsets).toEqual([...offsets].sort((a, b) => b - a))
    expect(offsets.at(-1)).toBeLessThan(0.02)
    expect(offsets.at(-1)).toBeGreaterThanOrEqual(0)
  })

  it('starts none in silence, and the ones already out finish their trip', () => {
    const contours = new Contours()
    play(contours, 2000)
    expect(contours.count()).toBe(0)
    play(contours, 500, { beats: [{ at: 100 }] })
    expect(contours.count()).toBe(1)
    const before = contours.draw(REACH)[0]?.offset ?? 0
    play(contours, 1000)
    expect(contours.count()).toBe(1)
    expect(contours.draw(REACH)[0]?.offset).toBeGreaterThan(before)
    // The Reach at the quiet speed is five seconds away.
    play(contours, REACH / contourSpeed(0) * 1000)
    expect(contours.count()).toBe(0)
  })

  it('draws a louder beat thicker and brighter', () => {
    const contours = new Contours()
    play(contours, 300, { beats: [{ at: 100, loudness: 0.2 }, { at: 100 + 1000 / 60, loudness: 0.9 }] })
    const [quiet, loud] = contours.draw(REACH)
    expect(loud?.halfWidth).toBeGreaterThan((quiet?.halfWidth ?? 0) * 1.5)
    expect(loud?.alpha).toBeGreaterThan((quiet?.alpha ?? 0) * 1.5)
  })

  it('makes a drop\'s line many times as thick as a quiet beat\'s', () => {
    const widthAt = (loudness: number): number => {
      const contours = new Contours()
      contours.step(16, { isBeat: true, loudness, level: 0, energy: 0 }, REACH, 'out')
      return contours.draw(REACH)[0]?.halfWidth ?? 0
    }
    expect(widthAt(1)).toBeGreaterThan(widthAt(0.2) * 3.5)
    expect(widthAt(1)).toBeGreaterThan(widthAt(0.6) * 1.5)
  })

  it('goes by the hit at its loudest, just after the beat is detected, and by nothing later', () => {
    const contours = new Contours()
    const step = (isBeat: boolean, level: number): number => {
      contours.step(40, { isBeat, loudness: 0.2, level, energy: 0 }, REACH, 'out')
      return contours.draw(REACH)[0]?.halfWidth ?? 0
    }
    const atDetection = step(true, 0.2)
    const risen = step(false, 0.9)
    expect(risen).toBeGreaterThan(atDetection * 3)
    expect(step(false, 0.3)).toBe(risen)
    step(false, 0.3)
    expect(step(false, 1)).toBe(risen)
  })

  it('fades a line out by the end of the Reach', () => {
    const contours = new Contours()
    const alphas: number[] = []
    play(contours, 6000, { beats: [{ at: 10, loudness: 1 }] }, () => {
      const [line] = contours.draw(REACH)
      if (line) alphas.push(line.alpha)
    })
    expect(alphas[0]).toBeGreaterThan(0.95)
    expect(alphas).toEqual([...alphas].sort((a, b) => b - a))
    expect(alphas.at(-1)).toBeLessThan(0.01)
    expect(contours.count()).toBe(0)
  })

  it('travels further in the same time at higher energy', () => {
    const offsetAfter = (energy: number): number => {
      const contours = new Contours()
      play(contours, 400, { beats: [{ at: 100 }], energy })
      return contours.draw(REACH)[0]?.offset ?? 0
    }
    expect(offsetAfter(0.5)).toBeGreaterThan(offsetAfter(0) * 3)
    expect(offsetAfter(1)).toBeGreaterThan(offsetAfter(0.5) * 1.5)
  })

  it('moves the same at 30 and 120 frames a second', () => {
    // Beats on times that fall on a frame at both rates.
    const beats = [{ at: 100, loudness: 0.3 }, { at: 600, loudness: 0.8 }, { at: 1100, loudness: 0.5 }]
    const linesAt = (fps: number): ReturnType<Contours['draw']> => {
      const contours = new Contours()
      play(contours, 1500, { beats, energy: 0.2, fps })
      return contours.draw(REACH)
    }
    const slow = linesAt(30)
    const fast = linesAt(120)
    expect(slow).toHaveLength(3)
    expect(fast).toHaveLength(3)
    slow.forEach((line, index) => {
      expect(fast[index]?.offset).toBeCloseTo(line.offset, 6)
      expect(fast[index]?.alpha).toBeCloseTo(line.alpha, 6)
      expect(fast[index]?.halfWidth).toBe(line.halfWidth)
      expect(fast[index]?.color).toBe(line.color)
    })
  })

  it('never shows more than eight, and lets the oldest go early', () => {
    const contours = new Contours()
    let most = 0
    // Quiet, so a line would stay out for five seconds: twenty beats in that time.
    play(contours, 5000, { beats: everyMs(250, 20) }, () => {
      most = Math.max(most, contours.count())
    })
    expect(most).toBe(MAX_CONTOURS)
    // The oldest left is nowhere near the end of the Reach: the ones before it went early, by fading, not by getting there.
    const [oldest] = contours.draw(REACH)
    expect(oldest?.offset).toBeLessThan(REACH * 0.5)
  })

  it('fades the oldest over a moment as the last place is taken', () => {
    const contours = new Contours()
    play(contours, 250 * MAX_CONTOURS, { beats: everyMs(250, MAX_CONTOURS, 1), fps: 100 })
    expect(contours.count()).toBe(MAX_CONTOURS)
    const first = contours.draw(REACH)[0]
    const alphas: number[] = []
    play(contours, EARLY_FADE_MS - 20, { fps: 100 }, () => alphas.push(contours.draw(REACH).find(({ color }) => color === first?.color)?.alpha ?? 0))
    expect(alphas.at(-1)).toBeLessThan((first?.alpha ?? 0) * 0.2)
    expect(alphas.at(-1)).toBeGreaterThan(0)
    play(contours, 40, { fps: 100 })
    expect(contours.count()).toBe(MAX_CONTOURS - 1)
  })

  it('drops the oldest at once when beats come faster than it can fade', () => {
    const contours = new Contours()
    let most = 0
    play(contours, 2000, { beats: everyMs(50, 40), fps: 120 }, () => {
      most = Math.max(most, contours.count())
    })
    expect(most).toBe(MAX_CONTOURS)
  })

  it('gives each line the next color', () => {
    const contours = new Contours()
    play(contours, 1000, { beats: everyMs(200, 4) })
    expect(contours.draw(REACH).map(({ color }) => color)).toEqual([0, 1, 2, 3])
  })

  it('closes in on the body with In, and a line keeps the way it set out', () => {
    const contours = new Contours()
    play(contours, 500, { beats: [{ at: 100 }], direction: 'in' })
    const inward = contours.draw(REACH)[0]?.offset ?? 0
    expect(inward).toBeLessThan(0)
    // The same trip as an outward line, the other way.
    const out = new Contours()
    play(out, 500, { beats: [{ at: 100 }] })
    expect(inward).toBeCloseTo(-(out.draw(REACH)[0]?.offset ?? 0), 9)
    play(contours, 500, { beats: [{ at: 100 }], direction: 'out' })
    const [first, second] = contours.draw(REACH)
    expect(first?.offset).toBeLessThan(inward)
    expect(second?.offset).toBeGreaterThan(0)
  })

  it('ends a line sooner with a shorter Reach', () => {
    const contours = new Contours()
    play(contours, 1200, { beats: [{ at: 100 }], reach: 0.05 })
    expect(contours.count()).toBe(0)
  })

  it('forgets every line when cleared', () => {
    const contours = new Contours()
    play(contours, 500, { beats: everyMs(100, 4) })
    contours.clear()
    expect(contours.count()).toBe(0)
  })
})

describe('OutlineWave', () => {
  const run = (wave: OutlineWave, frames: number, fps: number, beatOn: number | null = null, energy = 0.5, loudness = 1): void => {
    for (let frame = 1; frame <= frames; frame++) wave.step(1000 / fps, { isBeat: frame === beatOn, loudness, level: 0, energy }, REACH, 'out')
  }

  it('is not there until a beat, then leaves the outline and weakens as it goes', () => {
    const wave = new OutlineWave()
    run(wave, 30, 60)
    expect(wave.draw(REACH)).toBeNull()
    run(wave, 1, 60, 1)
    const start = wave.draw(REACH)
    // The ring lies ahead of the outline: its inner edge is on it.
    expect(start?.distance).toBe(start?.halfWidth)
    expect(start?.bend).toBeGreaterThan(0.03)
    run(wave, 6, 60)
    const later = wave.draw(REACH)
    expect(later?.distance).toBeGreaterThan((start?.distance ?? 0) + 0.05)
    expect(later?.bend).toBeLessThan(start?.bend ?? 0)
    expect(later?.bend).toBeGreaterThan(0)
  })

  it('goes well past the Reach, and refracts as the Shockwave in Effects does: its push is larger than its ring is wide, at any Reach', () => {
    const wave = new OutlineWave()
    run(wave, 1, 60, 1)
    run(wave, 15, 60)
    expect(wave.draw(REACH)?.distance).toBeGreaterThan(REACH)
    ;[0.05, 0.25, 0.5].forEach((reach) => {
      const burst = new OutlineWave()
      burst.step(16, { isBeat: true, loudness: 1, level: 1, energy: 1 }, reach, 'out')
      const { bend = 0, halfWidth = 1 } = burst.draw(reach) ?? {}
      expect(bend).toBeGreaterThan(halfWidth * 2)
      expect(halfWidth).toBeCloseTo(0.0625, 9)
    })
  })

  it('is gone at the end of its own way', () => {
    expect(WAVE_REACHES).toBeGreaterThan(1)
    const wave = new OutlineWave()
    run(wave, 1, 60, 1)
    run(wave, 60, 60)
    expect(wave.draw(REACH)).toBeNull()
  })

  it('goes in with the switch on In, pushing that way too, and keeps the way it set out', () => {
    const wave = new OutlineWave()
    const loud = { loudness: 1, level: 0, energy: 0.5 }
    wave.step(16, { ...loud, isBeat: true }, REACH, 'in')
    const start = wave.draw(REACH)
    expect(start?.distance).toBeLessThan(0)
    expect(start?.bend).toBeLessThan(0)
    wave.step(50, { ...loud, isBeat: false }, REACH, 'out')
    expect(wave.draw(REACH)?.distance).toBeLessThan(start?.distance ?? 0)
  })

  it('starts again on a beat while it is out', () => {
    const wave = new OutlineWave()
    run(wave, 1, 60, 1)
    run(wave, 5, 60)
    run(wave, 1, 60, 1)
    expect(wave.draw(REACH)?.distance).toBe(wave.draw(REACH)?.halfWidth)
  })

  it('bends less for a quiet beat', () => {
    const quiet = new OutlineWave()
    const loud = new OutlineWave()
    run(quiet, 1, 60, 1, 0.5, 0)
    run(loud, 1, 60, 1, 0.5, 1)
    expect(quiet.draw(REACH)?.bend).toBeCloseTo((loud.draw(REACH)?.bend ?? 0) * 0.8, 9)
  })

  it('is at the same place after the same time at 30 and 120 frames a second', () => {
    const slow = new OutlineWave()
    const fast = new OutlineWave()
    run(slow, 1, 30, 1)
    run(slow, 3, 30)
    run(fast, 4, 120, 4)
    run(fast, 12, 120)
    expect(fast.draw(REACH)?.distance).toBeCloseTo(slow.draw(REACH)?.distance ?? 0, 9)
  })
})

describe('outlineGlow', () => {
  it('always shows, and swells with the beat past its full color', () => {
    const rest = outlineGlow(0, 1, REACH)
    const beat = outlineGlow(1, 1, REACH)
    const fading = outlineGlow(0.5, 1, REACH)
    expect(rest.intensity).toBeGreaterThan(0.5)
    expect(beat.intensity).toBeGreaterThan(1.5)
    expect(beat.width).toBeGreaterThan(rest.width * 2)
    expect(fading.intensity).toBeGreaterThan(rest.intensity)
    expect(fading.intensity).toBeLessThan(beat.intensity)
    expect(fading.width).toBeGreaterThan(rest.width)
    expect(fading.width).toBeLessThan(beat.width)
  })

  it('swells less for a quiet beat, and spreads with the Reach', () => {
    expect(outlineGlow(1, 0.2, REACH).intensity).toBeLessThan(outlineGlow(1, 1, REACH).intensity)
    expect(outlineGlow(1, 1, 0.5).width).toBeCloseTo(outlineGlow(1, 1, 0.25).width * 2, 9)
  })
})

describe('the settings as numbers', () => {
  it('reads the Reach as a share of the screen height, within the slider range', () => {
    expect(reachHeights(25)).toBe(0.25)
    expect(reachHeights(900)).toBe(0.5)
    expect(reachHeights(-3)).toBe(0.05)
    expect(reachHeights(NaN)).toBe(0.25)
  })

  it('reads an energy as a share of full', () => {
    expect(energyShare(0)).toBe(0)
    expect(energyShare(16)).toBe(0.5)
    expect(energyShare(500)).toBe(1)
  })
})
