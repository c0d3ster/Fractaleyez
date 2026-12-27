import { describe, expect, it } from 'vitest'
import { QUALITY_PROFILES } from '../../config/quality.config'
import { nebulaFamily } from './nebula'
import { CAMERA_DISTANCE, nebulaPixel, nebulaScene, nebulaSteps } from './nebula-math'
import { NEBULA_MAX_STEPS, NEBULA_MIN_STEPS, NEBULA_STEPS } from './nebula-steps'

const STEPS = NEBULA_STEPS
const shapes = [[0.42, 0.27], [0.24, 0.41], [0.6, 0.13], [0.33, 0.2]] as const
const pixels = Array.from({ length: 40 }, (_, i) => [Math.sin(i * 3.7) * 0.8, Math.cos(i * 5.3) * 0.45] as const)

describe('nebula math', () => {
  it('loops: one period later (half a turn of the camera) every pixel is the same', () => {
    shapes.forEach(([angleXY, angleYZ]) => {
      pixels.forEach(([x, y]) => {
        const now = nebulaPixel(angleXY, angleYZ, x, y, 0.3, CAMERA_DISTANCE, STEPS)
        const later = nebulaPixel(angleXY, angleYZ, x, y, 1.3, CAMERA_DISTANCE, STEPS)
        expect(later.light).toBeCloseTo(now.light, 9)
        expect(later.hue).toBeCloseTo(now.hue, 9)
      })
    })
  })

  it('is mirrored in x and z, which is what makes half a turn the same picture', () => {
    shapes.forEach(([angleXY, angleYZ]) => {
      const here = nebulaScene(angleXY, angleYZ, 0.7, -0.4, 1.3)
      const mirrored = nebulaScene(angleXY, angleYZ, -0.7, -0.4, -1.3)
      expect(mirrored.distance).toBeCloseTo(here.distance, 12)
      expect(mirrored.nearAxis).toBeCloseTo(here.nearAxis, 12)
    })
  })

  it('keeps every pixel finite and its light between 0 and 1, at every shape of the tour', () => {
    nebulaFamily.tour.forEach(([angleXY, angleYZ], stop) => {
      const [x, y] = pixels[stop % pixels.length]!
      const { light, hue } = nebulaPixel(angleXY, angleYZ, x, y, stop / 7, CAMERA_DISTANCE, STEPS)
      expect(light).toBeGreaterThanOrEqual(0)
      expect(light).toBeLessThanOrEqual(1)
      expect(hue).toBeGreaterThanOrEqual(0)
      expect(hue).toBeLessThanOrEqual(1)
    })
  })

  it('shows cloud, not an empty screen, at the default view', () => {
    const lights = pixels.map(([x, y]) => nebulaPixel(0.42, 0.27, x, y, 0, CAMERA_DISTANCE, STEPS).light)
    expect(lights.filter((light) => light > 0.1).length).toBeGreaterThan(lights.length * 0.6)
    // And not a washed out one: the exposure leaves room for the Glow effect.
    expect(lights.filter((light) => light > 0.9).length).toBeLessThan(lights.length * 0.2)
  })

  it('runs the bench Light setting on Balanced, fewer steps on Saver and more above, within its limits', () => {
    expect(nebulaSteps(QUALITY_PROFILES.balanced.fractalIterations)).toBe(28)
    expect(nebulaSteps(QUALITY_PROFILES.saver.fractalIterations)).toBe(18)
    expect(nebulaSteps(QUALITY_PROFILES.quality.fractalIterations)).toBe(37)
    expect(nebulaSteps(QUALITY_PROFILES.ultra.fractalIterations)).toBe(56)
    expect(nebulaSteps(1)).toBe(NEBULA_MIN_STEPS)
    expect(nebulaSteps(10000)).toBe(NEBULA_MAX_STEPS)
  })
})

describe('the nebula type', () => {
  it('starts the Tour in the middle of both angles and keeps the whole tour on the pad', () => {
    const [re, im] = nebulaFamily.tour[Math.floor(nebulaFamily.tour.length / 2)]!
    expect(re).toBeCloseTo(0.42, 9)
    expect(im).toBeCloseTo(0.27, 9)
    const { reMin, reMax, imMin, imMax } = nebulaFamily.mapView
    nebulaFamily.tour.forEach(([tourRe, tourIm]) => {
      expect(tourRe).toBeGreaterThan(reMin)
      expect(tourRe).toBeLessThan(reMax)
      expect(tourIm).toBeGreaterThan(imMin)
      expect(tourIm).toBeLessThan(imMax)
    })
  })

  it('paints a thumbnail that is mostly cloud', () => {
    const counts = pixels.map(([x, y]) => nebulaFamily.thumbnailPixel!(2 * x, 2 * y, 2 / 59, { re: 0.42, im: 0.27 }))
    counts.forEach((count) => {
      expect(count).toBeGreaterThanOrEqual(-1)
      expect(count).toBeLessThanOrEqual(5)
    })
    expect(counts.filter((count) => count >= 0).length).toBeGreaterThan(counts.length * 0.6)
  })

  it('scales the audio and drift well down, since a small change of angle is a big change of shape', () => {
    const offset = nebulaFamily.shapeOffset?.({ re: 0.42, im: 0.27 }, { re: 0.2, im: -0.1 })
    expect(offset?.re).toBeCloseTo(0.03, 9)
    expect(offset?.im).toBeCloseTo(-0.015, 9)
  })
})
