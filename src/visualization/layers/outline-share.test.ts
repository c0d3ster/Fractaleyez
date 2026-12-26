import { describe, expect, it } from 'vitest'

import { OutlineShare } from './outline-share'

const FADE_MS = 400

describe('OutlineShare', () => {
  it('goes with its picture as that fades out and the next one fades in', () => {
    const outline = new OutlineShare()
    const shares = [1, 0.75, 0.5, 0.25, 0, 0, 0.25, 0.5, 0.75, 1].map((pictureOpacity) => outline.step({ pictureOpacity, hasPeople: true }, 100, FADE_MS))
    expect(shares).toEqual([1, 0.75, 0.5, 0.25, 0, 0, 0.25, 0.5, 0.75, 1])
  })

  it('fades in a mask that comes after its picture, and fades out one whose picture was cut away', () => {
    const outline = new OutlineShare()
    outline.step({ pictureOpacity: 1, hasPeople: true }, 100, FADE_MS)
    const gone = [1, 2, 3, 4].map(() => outline.step({ pictureOpacity: 0, hasPeople: true }, 100, FADE_MS))
    expect(gone).toEqual([0.75, 0.5, 0.25, 0])
    expect(outline.step({ pictureOpacity: 1, hasPeople: true }, 100, FADE_MS)).toBe(0.25)
  })

  it('takes up the picture\'s opacity at once when nobody was outlined before', () => {
    const outline = new OutlineShare()
    expect(outline.step({ pictureOpacity: 1, hasPeople: false }, 16, FADE_MS)).toBe(1)
    expect(outline.step({ pictureOpacity: 0.1, hasPeople: true }, 16, FADE_MS)).toBe(0.1)
  })
})
