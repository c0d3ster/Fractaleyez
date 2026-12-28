import { describe, expect, it } from 'vitest'
import { QUALITY_PROFILES } from '../../config/quality.config'
import { nebulaFamily } from './nebula'
import { CAMERA_DISTANCE, DISTANCE_FAR, DISTANCE_NEAR, EXPOSURE_MAX, EXPOSURE_TARGET, frameExposure, nebulaDistance, nebulaPixel, nebulaScene, nebulaSteps } from './nebula-math'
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

  it('mirrors every frame left to right, all the way around the circle', () => {
    shapes.forEach(([angleXY, angleYZ]) => {
      ;[0, 0.13, 0.5, 0.77].forEach((phase) => {
        const right = nebulaPixel(angleXY, angleYZ, 0.6, -0.3, phase, CAMERA_DISTANCE, STEPS)
        const left = nebulaPixel(angleXY, angleYZ, -0.6, -0.3, phase, CAMERA_DISTANCE, STEPS)
        const below = nebulaPixel(angleXY, angleYZ, 0.6, 0.3, phase, CAMERA_DISTANCE, STEPS)
        expect(left.light).toBeCloseTo(right.light, 10)
        expect(left.hue).toBeCloseTo(right.hue, 10)
        // Not top to bottom, except where the camera faces the shape square on.
        if (phase === 0.13 || phase === 0.77) expect(Math.abs(below.light - right.light)).toBeGreaterThan(1e-6)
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
    const exposure = frameExposure(0.42, 0.27, 0, CAMERA_DISTANCE)
    const lights = pixels.map(([x, y]) => nebulaPixel(0.42, 0.27, x, y, 0, CAMERA_DISTANCE, STEPS, exposure).light)
    expect(lights.filter((light) => light > 0.1).length).toBeGreaterThan(lights.length * 0.6)
    // And not a washed out one: the exposure leaves room for the Glow effect.
    expect(lights.filter((light) => light > 0.9).length).toBeLessThan(lights.length * 0.3)
  })

  it('exposes every frame to the same average brightness: thin shapes and full ones, anywhere on the circle the camera makes, near and far', () => {
    const brightness = (angleXY: number, angleYZ: number, phase: number, distance: number): number => {
      const exposure = frameExposure(angleXY, angleYZ, phase, distance)
      let sum = 0
      let count = 0
      // A different, finer grid than the one the exposure was measured on.
      for (let j = 0; j < 9; j++) {
        for (let i = 0; i < 15; i++) {
          sum += nebulaPixel(angleXY, angleYZ, ((i + 0.5) / 15 - 0.5) * (16 / 9), 0.5 - (j + 0.5) / 9, phase, distance, STEPS, exposure).light
          count++
        }
      }
      return sum / count
    }
    const misses: number[] = []
    ;[0, 15, 30, 45, 60].forEach((stop) => {
      const [angleXY, angleYZ] = nebulaFamily.tour[stop]!
      ;[0, 0.3, 0.5, 0.8].forEach((phase) => {
        // The default Scale, and the nearest and farthest the Scale can put the camera.
        ;[1, DISTANCE_NEAR, DISTANCE_FAR].forEach((distance) => misses.push(Math.abs(brightness(angleXY, angleYZ, phase, distance * CAMERA_DISTANCE) - EXPOSURE_TARGET)))
      })
    })
    // Nearly every frame is on target; the few at the far end of the Scale that the exposure's limit holds back are still close.
    expect(misses.filter((miss) => miss < 0.08).length).toBeGreaterThan(misses.length * 0.9)
    expect(Math.max(...misses)).toBeLessThan(0.2)
  })

  it('needs far more exposure for a thin shape than a full one, which is why one value for all left the thin ones dark', () => {
    expect(frameExposure(0.33, 0.41, 0.3, CAMERA_DISTANCE) / frameExposure(0.51, 0.13, 0.3, CAMERA_DISTANCE)).toBeGreaterThan(1.8)
  })

  it('keeps the camera within the distances that give a picture, whatever the Scale', () => {
    expect(nebulaDistance(0.006)).toBeCloseTo(CAMERA_DISTANCE, 9)
    expect(nebulaDistance(0.5)).toBeCloseTo(DISTANCE_FAR * CAMERA_DISTANCE, 9)
    expect(nebulaDistance(50)).toBeCloseTo(DISTANCE_FAR * CAMERA_DISTANCE, 9)
    expect(nebulaDistance(1e-9)).toBeCloseTo(DISTANCE_NEAR * CAMERA_DISTANCE, 9)
  })

  it('stays inside its limits on an empty view', () => {
    expect(frameExposure(0.42, 0.27, 0.3, 400)).toBeCloseTo(EXPOSURE_MAX, 2)
  })

  it('holds steady in motion: a hair of camera movement changes the picture by a hair, so it does not boil', () => {
    // 1/20000 of a loop period is about one frame of the camera's circle at the default Speed.
    const HAIR = 0.00005
    const picture = (angleXY: number, angleYZ: number, phase: number, exposure: number): number[] => {
      const lights: number[] = []
      for (let j = 0; j < 18; j++) {
        for (let i = 0; i < 32; i++) lights.push(nebulaPixel(angleXY, angleYZ, ((i + 0.5) / 32 - 0.5) * (16 / 9), 0.5 - (j + 0.5) / 18, phase, CAMERA_DISTANCE, STEPS, exposure).light)
      }
      return lights
    }
    ;[[0.42, 0.27], [0.24, 0.27], [0.6, 0.27]].forEach(([angleXY, angleYZ]) => {
      ;[0.2, 0.4, 0.8].forEach((phase) => {
        const exposure = frameExposure(angleXY!, angleYZ!, phase, CAMERA_DISTANCE)
        const before = picture(angleXY!, angleYZ!, phase, exposure)
        const after = picture(angleXY!, angleYZ!, phase + HAIR, exposure)
        const change = before.reduce((sum, light, k) => sum + Math.abs(light - after[k]!), 0) / before.length
        // With a hard count of the steps at the surface this was 0.010 to 0.023 of full brightness.
        expect(change).toBeLessThan(0.009)
      })
    })
  })

  it('travels the shape evenly: paced by how fast the picture is changing, it changes at about the same rate all the way round', () => {
    const STEP = 0.002
    const picture = (angleXY: number, angleYZ: number, phase: number, exposure: number): number[] => {
      const lights: number[] = []
      for (let j = 0; j < 18; j++) {
        for (let i = 0; i < 32; i++) lights.push(nebulaPixel(angleXY, angleYZ, ((i + 0.5) / 32 - 0.5) * (16 / 9), 0.5 - (j + 0.5) / 18, phase, CAMERA_DISTANCE, STEPS, exposure).light)
      }
      return lights
    }
    ;[0, 30, 60].forEach((stop) => {
      const [angleXY, angleYZ] = nebulaFamily.tour[stop]!
      const unpaced: number[] = []
      const paced: number[] = []
      for (let k = 0; k < 24; k++) {
        const phase = k / 24 + 0.006
        const exposure = frameExposure(angleXY, angleYZ, phase, CAMERA_DISTANCE)
        const before = picture(angleXY, angleYZ, phase, exposure)
        const after = picture(angleXY, angleYZ, phase + STEP, exposure)
        const change = before.reduce((sum, light, i) => sum + Math.abs(light - after[i]!), 0) / before.length / STEP
        unpaced.push(change)
        paced.push(change * nebulaFamily.frameMeasure!({ re: angleXY, im: angleYZ }, phase, 0.006).pace)
      }
      const spread = (values: number[]): number => Math.max(...values) / Math.min(...values)
      // Unpaced, the same turn of the camera changes the picture three to seven times more at some points of the circle.
      expect(spread(unpaced)).toBeGreaterThan(2.8)
      expect(spread(paced)).toBeLessThan(2.5)
      expect(spread(paced)).toBeLessThan(0.8 * spread(unpaced))
    })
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

  it('paints a thumbnail with shape in it: bright billows, dim haze and everything between', () => {
    const counts: number[] = []
    for (let j = 0; j < 20; j++) {
      for (let i = 0; i < 30; i++) counts.push(nebulaFamily.thumbnailPixel!(((i / 29) * 2 - 1) * 1.5, 1 - (j / 19) * 2, 2 / 19, { re: 0.42, im: 0.27 }))
    }
    counts.forEach((count) => {
      expect(count).toBeGreaterThanOrEqual(-1)
      expect(count).toBeLessThanOrEqual(16)
    })
    // Not one flat color: a fair share of the picture is bright, and a fair share dim.
    expect(counts.filter((count) => count >= 0 && count < 2).length).toBeGreaterThan(counts.length * 0.1)
    expect(counts.filter((count) => count > 5 || count < 0).length).toBeGreaterThan(counts.length * 0.12)
  })

  it('circles slowly: two minutes a circle at the default Speed with no music (a zoom loop takes 25 s)', () => {
    expect(nebulaFamily.loopPace).toBeCloseTo(25 / 120, 9)
    // The fractal layer leaves the pace alone otherwise: the multiplier equals the reference.
    expect(nebulaFamily.fixedPoint({ re: 0.42, im: 0.27 }, null).lambdaMag).toBeCloseTo(nebulaFamily.referenceMultiplier!, 9)
  })

  it('scales the audio and drift well down, since a small change of angle is a big change of shape', () => {
    const offset = nebulaFamily.shapeOffset?.({ re: 0.42, im: 0.27 }, { re: 0.2, im: -0.1 })
    expect(offset?.re).toBeCloseTo(0.03, 9)
    expect(offset?.im).toBeCloseTo(-0.015, 9)
  })
})
