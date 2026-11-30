import { describe, expect, it } from 'vitest'

import { orbitColorBand } from './orbit-color-bands'

const bandsAt = (cycles: number, count = 800): Set<number> => new Set(Array.from({ length: count }, (_, index) => orbitColorBand(index, count, cycles)))

describe('orbitColorBand', () => {
  it('keeps a layer one color at Cycles 1 and below, as the orbit always was', () => {
    expect(bandsAt(1)).toEqual(new Set([0]))
    expect(bandsAt(0.25)).toEqual(new Set([0]))
  })

  it('gives a layer as many colors as Cycles', () => {
    expect(bandsAt(2)).toEqual(new Set([0, 1]))
    expect(bandsAt(4).size).toBe(4)
    expect(bandsAt(8).size).toBe(8)
  })

  it('splits the layer into even runs along its particles', () => {
    expect(orbitColorBand(0, 800, 2)).toBe(0)
    expect(orbitColorBand(399, 800, 2)).toBe(0)
    expect(orbitColorBand(400, 800, 2)).toBe(1)
    expect(orbitColorBand(799, 800, 2)).toBe(1)
  })

  it('adds a band smoothly while Cycles eases between whole numbers', () => {
    expect(bandsAt(1.5)).toEqual(new Set([0, 1]))
    const second = Array.from({ length: 800 }, (_, index) => orbitColorBand(index, 800, 1.25)).filter((band) => band === 1).length
    expect(second).toBeLessThan(800 / 4)
    expect(second).toBeGreaterThan(0)
  })
})
