import * as THREE from 'three'
import { describe, expect, it } from 'vitest'

import { applyCrop, cropToFill, drawnAspect, FULL_CROP, toScreen } from './video-crop'

const WIDE = 16 / 9
const PORTRAIT = 390 / 844

describe('cropToFill', () => {
  it.each([[WIDE, PORTRAIT], [WIDE, 21 / 9], [9 / 16, PORTRAIT], [1, WIDE]])('fills the screen in the picture\'s own proportions (%f on %f)', (picture, screen) => {
    const { width, height } = cropToFill(picture, screen)
    expect((picture * width) / height).toBeCloseTo(screen)
    expect(Math.max(width, height)).toBe(1)
    expect(drawnAspect(screen, { x: 0, y: 0, width, height })).toBeCloseTo(picture)
  })

  it('keeps the focus in the middle, up to the edges of the picture', () => {
    const middleOf = (focus: number): number => {
      const { x, width } = cropToFill(WIDE, PORTRAIT, focus)
      return x + width / 2
    }
    expect(middleOf(0.4)).toBeCloseTo(0.4)
    const half = cropToFill(WIDE, PORTRAIT).width / 2
    expect([middleOf(0), middleOf(1)]).toEqual([expect.closeTo(half), expect.closeTo(1 - half)])
  })

  it('crops nothing while a size is unknown', () => {
    expect([cropToFill(NaN, WIDE), cropToFill(WIDE, NaN), cropToFill(0, WIDE)]).toEqual([FULL_CROP, FULL_CROP, FULL_CROP])
  })
})

describe('applyCrop', () => {
  it.each([false, true])('draws each point of the picture where toScreen says (mirrored: %s)', (isMirrored) => {
    const crop = cropToFill(WIDE, PORTRAIT, 0.4)
    const texture = new THREE.Texture()
    applyCrop(texture, crop, isMirrored)
    texture.updateMatrix()
    const point = { x: 0.35, y: 0.2 }
    const onScreen = toScreen(point, crop, isMirrored)
    // Texture coordinates count from the bottom.
    const read = new THREE.Vector2(onScreen.x, 1 - onScreen.y).applyMatrix3(texture.matrix)
    expect([read.x, 1 - read.y]).toEqual([expect.closeTo(point.x), expect.closeTo(point.y)])
  })
})
