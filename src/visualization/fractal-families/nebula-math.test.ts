import { describe, expect, it } from 'vitest'
import { QUALITY_PROFILES } from '../../config/quality.config'
import { nebulaFamily } from './nebula'
import { CAMERA_DISTANCE, cameraAt, DISTANCE_FAR, DISTANCE_NEAR, EXPOSURE_MAX, EXPOSURE_MAX_MARBLES, EXPOSURE_TARGET, frameExposure, nebulaDistance, nebulaPixel, nebulaScene, nebulaShape, nebulaSteps, steeredHeading, stepCamera, type NebulaCamera, type NebulaShape } from './nebula-math'
import { NEBULA_MAX_STEPS, NEBULA_MIN_STEPS, NEBULA_STEPS } from './nebula-steps'

const STEPS = NEBULA_STEPS
// Across the angles and the fold counts, whole and between two.
const shapes = [nebulaShape(0.5, 5), nebulaShape(0, 8), nebulaShape(1, 3), nebulaShape(0.25, 6.4), nebulaShape(0.7, 1), nebulaShape(0.3, 2.5)]
const DEFAULT = nebulaShape(0.5, 5)
const at = (stop: number): NebulaShape => nebulaShape(...nebulaFamily.tour[stop]!)
const pixels = Array.from({ length: 40 }, (_, i) => [Math.sin(i * 3.7) * 0.8, Math.cos(i * 5.3) * 0.45] as const)

describe('nebula math', () => {
  it('loops: one period later (half a turn of the camera) every pixel is the same', () => {
    shapes.forEach((shape) => {
      pixels.forEach(([x, y]) => {
        const now = nebulaPixel(shape, x, y, 0.3, CAMERA_DISTANCE, STEPS)
        const later = nebulaPixel(shape, x, y, 1.3, CAMERA_DISTANCE, STEPS)
        expect(later.light).toBeCloseTo(now.light, 9)
        expect(later.hue).toBeCloseTo(now.hue, 9)
      })
    })
  })

  it('mirrors every frame left to right, all the way around the circle', () => {
    shapes.forEach((shape) => {
      ;[0, 0.13, 0.5, 0.77].forEach((phase) => {
        const right = nebulaPixel(shape, 0.6, -0.3, phase, CAMERA_DISTANCE, STEPS)
        const left = nebulaPixel(shape, -0.6, -0.3, phase, CAMERA_DISTANCE, STEPS)
        const below = nebulaPixel(shape, 0.6, 0.3, phase, CAMERA_DISTANCE, STEPS)
        expect(left.light).toBeCloseTo(right.light, 10)
        expect(left.hue).toBeCloseTo(right.hue, 10)
        // Not top to bottom, except where the camera faces the shape square on.
        if (shape === shapes[0] && (phase === 0.13 || phase === 0.77)) expect(Math.abs(below.light - right.light)).toBeGreaterThan(1e-6)
      })
    })
  })

  it('is mirrored in x and z, which is what makes half a turn the same picture', () => {
    shapes.forEach((shape) => {
      const here = nebulaScene(shape, 0.7, -0.4, 1.3)
      const mirrored = nebulaScene(shape, -0.7, -0.4, -1.3)
      expect(mirrored.distance).toBeCloseTo(here.distance, 12)
      expect(mirrored.nearAxis).toBeCloseTo(here.nearAxis, 12)
    })
  })

  it('keeps every pixel finite and its light between 0 and 1, at every shape of the tour', () => {
    nebulaFamily.tour.forEach((_, stop) => {
      const [x, y] = pixels[stop % pixels.length]!
      const { light, hue } = nebulaPixel(at(stop), x, y, stop / 7, CAMERA_DISTANCE, STEPS)
      expect(light).toBeGreaterThanOrEqual(0)
      expect(light).toBeLessThanOrEqual(1)
      expect(hue).toBeGreaterThanOrEqual(0)
      expect(hue).toBeLessThanOrEqual(1)
    })
  })

  it('fills the screen at the default view', () => {
    const exposure = frameExposure(DEFAULT, 0, CAMERA_DISTANCE)
    const lights = pixels.map(([x, y]) => nebulaPixel(DEFAULT, x, y, 0, CAMERA_DISTANCE, STEPS, exposure).light)
    expect(lights.filter((light) => light > 0.1).length).toBeGreaterThan(lights.length * 0.6)
    // And not a washed out one: the exposure leaves room for the Glow effect.
    expect(lights.filter((light) => light > 0.9).length).toBeLessThan(lights.length * 0.3)
  })

  it('exposes every frame that fills the screen (4 folds and up) to the same average brightness, anywhere on the circle the camera makes, near and far', () => {
    const brightness = (shape: NebulaShape, phase: number, distance: number): number => {
      const exposure = frameExposure(shape, phase, distance)
      let sum = 0
      let count = 0
      // A different, finer grid than the one the exposure was measured on.
      for (let j = 0; j < 9; j++) {
        for (let i = 0; i < 15; i++) {
          sum += nebulaPixel(shape, ((i + 0.5) / 15 - 0.5) * (16 / 9), 0.5 - (j + 0.5) / 9, phase, distance, STEPS, exposure).light
          count++
        }
      }
      return sum / count
    }
    const misses: number[] = []
    ;[36, 50, 64, 79, 93].forEach((stop) => {
      const shape = at(stop)
      ;[0, 0.3, 0.5, 0.8].forEach((phase) => {
        // The default Scale, and the nearest and farthest the Scale can put the camera.
        ;[1, DISTANCE_NEAR, DISTANCE_FAR].forEach((distance) => misses.push(Math.abs(brightness(shape, phase, distance * CAMERA_DISTANCE) - EXPOSURE_TARGET)))
      })
    })
    // Nearly every frame is on target. The few the exposure's limit holds back are 4 folds at the far end of the Scale.
    expect(misses.filter((miss) => miss < 0.08).length).toBeGreaterThan(misses.length * 0.9)
    expect(Math.max(...misses)).toBeLessThan(0.35)
  })

  it('needs far more exposure with few folds than with many, which is why one value for all would leave some dark', () => {
    expect(frameExposure(nebulaShape(0.5, 4), 0.3, CAMERA_DISTANCE) / frameExposure(nebulaShape(0.5, 8), 0.3, CAMERA_DISTANCE)).toBeGreaterThan(1.8)
  })

  it('keeps the camera within the distances that give a picture, whatever the Scale', () => {
    expect(nebulaDistance(0.006)).toBeCloseTo(CAMERA_DISTANCE, 9)
    expect(nebulaDistance(0.5)).toBeCloseTo(DISTANCE_FAR * CAMERA_DISTANCE, 9)
    expect(nebulaDistance(50)).toBeCloseTo(DISTANCE_FAR * CAMERA_DISTANCE, 9)
    expect(nebulaDistance(1e-9)).toBeCloseTo(DISTANCE_NEAR * CAMERA_DISTANCE, 9)
  })

  it('stays inside its limits on an empty view, with a lower limit for the marbles of 3 folds and fewer', () => {
    expect(frameExposure(DEFAULT, 0.3, 400)).toBeCloseTo(EXPOSURE_MAX, 2)
    expect(frameExposure(nebulaShape(0.5, 4), 0.3, 400)).toBeCloseTo(EXPOSURE_MAX, 2)
    expect(frameExposure(nebulaShape(0.5, 3), 0.3, 400)).toBeCloseTo(EXPOSURE_MAX_MARBLES, 2)
    expect(frameExposure(nebulaShape(0.5, 1), 0.3, 400)).toBeCloseTo(EXPOSURE_MAX_MARBLES, 2)
  })

  it('holds steady in motion: a hair of camera movement changes the picture by a hair, so it does not boil', () => {
    // 1/20000 of a loop period is about one frame of the camera's circle at the default Speed.
    const HAIR = 0.00005
    const picture = (shape: NebulaShape, phase: number, exposure: number): number[] => {
      const lights: number[] = []
      for (let j = 0; j < 18; j++) {
        for (let i = 0; i < 32; i++) lights.push(nebulaPixel(shape, ((i + 0.5) / 32 - 0.5) * (16 / 9), 0.5 - (j + 0.5) / 18, phase, CAMERA_DISTANCE, STEPS, exposure).light)
      }
      return lights
    }
    ;[DEFAULT, nebulaShape(0.5, 8), nebulaShape(0, 3), nebulaShape(0.6, 6.5)].forEach((shape) => {
      ;[0.2, 0.4, 0.8].forEach((phase) => {
        const exposure = frameExposure(shape, phase, CAMERA_DISTANCE)
        const before = picture(shape, phase, exposure)
        const after = picture(shape, phase + HAIR, exposure)
        const change = before.reduce((sum, light, k) => sum + Math.abs(light - after[k]!), 0) / before.length
        // With a hard count of the steps at the surface this was 0.010 to 0.023 of full brightness.
        expect(change).toBeLessThan(0.009)
      })
    })
  })

  it('travels the shape evenly: paced by how fast the picture is changing, it changes at about the same rate all the way round', () => {
    const STEP = 0.002
    const picture = (shape: NebulaShape, phase: number, exposure: number): number[] => {
      const lights: number[] = []
      for (let j = 0; j < 18; j++) {
        for (let i = 0; i < 32; i++) lights.push(nebulaPixel(shape, ((i + 0.5) / 32 - 0.5) * (16 / 9), 0.5 - (j + 0.5) / 18, phase, CAMERA_DISTANCE, STEPS, exposure).light)
      }
      return lights
    }
    const spreads: [number, number][] = []
    ;[21, 36, 50, 64, 79, 93].forEach((stop) => {
      const shape = at(stop)
      const unpaced: number[] = []
      const paced: number[] = []
      for (let k = 0; k < 24; k++) {
        const phase = k / 24 + 0.006
        const exposure = frameExposure(shape, phase, CAMERA_DISTANCE)
        const before = picture(shape, phase, exposure)
        const after = picture(shape, phase + STEP, exposure)
        const change = before.reduce((sum, light, i) => sum + Math.abs(light - after[i]!), 0) / before.length / STEP
        unpaced.push(change)
        paced.push(change * nebulaFamily.frameMeasure!({ re: nebulaFamily.tour[stop]![0], im: nebulaFamily.tour[stop]![1] }, phase, 0.006).pace)
      }
      const spread = (values: number[]): number => Math.max(...values) / Math.min(...values)
      spreads.push([spread(unpaced), spread(paced)])
    })
    // Unpaced, the same turn of the camera changes the picture two to four times more at some points of the circle than at others.
    spreads.forEach(([, paced]) => expect(paced).toBeLessThan(2.5))
    const total = (index: 0 | 1): number => spreads.reduce((sum, pair) => sum + pair[index], 0)
    expect(total(1)).toBeLessThan(0.8 * total(0))
  })

  it('runs the bench Light setting on Balanced, fewer steps on Saver and more above, capped at 44 (Ultra)', () => {
    expect(nebulaSteps(QUALITY_PROFILES.balanced.fractalIterations)).toBe(28)
    expect(nebulaSteps(QUALITY_PROFILES.saver.fractalIterations)).toBe(18)
    expect(nebulaSteps(QUALITY_PROFILES.quality.fractalIterations)).toBe(37)
    expect(nebulaSteps(QUALITY_PROFILES.ultra.fractalIterations)).toBe(44)
    expect(nebulaSteps(1)).toBe(NEBULA_MIN_STEPS)
    expect(nebulaSteps(10000)).toBe(NEBULA_MAX_STEPS)
  })
})

describe('the nebula camera', () => {
  const close = (a: NebulaCamera, b: NebulaCamera, digits = 9): void => a.forEach((value, k) => expect(value).toBeCloseTo(b[k]!, digits))
  // Where the camera sits, for a distance of 1: back along its own z axis.
  const place = (camera: NebulaCamera): number[] => [-camera[6]!, -camera[7]!, -camera[8]!]
  const walk = (from: NebulaCamera, periods: number, steerX: number, steerY: number, steps = 400): NebulaCamera => {
    let camera = from
    for (let k = 0; k < steps; k++) camera = stepCamera(camera, periods / steps, steerX, steerY)
    return camera
  }

  it('follows its own path when nothing steers it, however small the steps', () => {
    close(walk(cameraAt(0), 0.73, 0, 0), cameraAt(0.73))
    close(walk(cameraAt(0.2), 3.1, 0, 0, 5000), cameraAt(3.3), 7)
  })

  it('draws the same pixel from the stepped camera as from its own path', () => {
    const camera = walk(cameraAt(0), 0.37, 0, 0)
    const stepped = nebulaPixel(nebulaShape(0.5, 5), 0.3, -0.2, 0.37, CAMERA_DISTANCE, STEPS, 1, camera)
    const own = nebulaPixel(nebulaShape(0.5, 5), 0.3, -0.2, 0.37, CAMERA_DISTANCE, STEPS)
    expect(stepped.light).toBeCloseTo(own.light, 9)
  })

  it('heads up the screen on its own, and where the steering points once that is pushed out', () => {
    expect(steeredHeading(0, 0)).toEqual({ x: 0, y: 1, speed: 1 })
    expect(steeredHeading(0, 1)).toEqual({ x: 0, y: 1, speed: 1 })
    const left = steeredHeading(-1, 0)
    expect(left.x).toBeCloseTo(-1, 9)
    expect(left.y).toBeCloseTo(0, 9)
    expect(left.speed).toBeCloseTo(1, 9)
    const corner = steeredHeading(-0.7, -0.7)
    expect(corner.x).toBeCloseTo(-Math.SQRT1_2, 9)
    expect(corner.y).toBeCloseTo(-Math.SQRT1_2, 9)
  })

  it('slows to a stop and comes back the other way when steered against its heading, with no snap', () => {
    const speeds = Array.from({ length: 41 }, (_, k) => steeredHeading(0, -k / 40))
    expect(speeds[0]!.speed).toBe(1)
    expect(Math.min(...speeds.map(({ speed }) => speed))).toBeLessThan(0.05)
    expect(speeds[40]!).toEqual({ x: expect.closeTo(0, 9), y: -1, speed: 1 })
    // The heading times the speed (the camera's travel) never jumps.
    speeds.slice(1).forEach(({ y, speed }, k) => expect(Math.abs(y * speed - speeds[k]!.y * speeds[k]!.speed)).toBeLessThan(0.25))
  })

  it('travels the way it is steered: up and down along its own circle, sideways off it', () => {
    const start = cameraAt(0)
    // Up the screen is the camera's x axis, right its -y axis.
    const moved = (steerX: number, steerY: number): { right: number; up: number } => {
      const [x, y, z] = place(stepCamera(start, 0.02, steerX, steerY)).map((value, k) => value - place(start)[k]!)
      return { right: -(x! * start[3]! + y! * start[4]! + z! * start[5]!), up: x! * start[0]! + y! * start[1]! + z! * start[2]! }
    }
    expect(moved(0, 0).up).toBeGreaterThan(0.05)
    expect(moved(0, 0).right).toBeCloseTo(0, 9)
    expect(moved(0, -1).up).toBeLessThan(-0.05)
    expect(moved(1, 0).right).toBeGreaterThan(0.05)
    expect(moved(1, 0).up).toBeCloseTo(0, 9)
    expect(moved(-1, 0).right).toBeLessThan(-0.05)
    const corner = moved(-0.7, -0.7)
    expect(corner.right).toBeLessThan(-0.03)
    expect(corner.up).toBeLessThan(-0.03)
    // Steered down it retraces its own circle backwards.
    close(walk(cameraAt(0.5), 0.3, 0, -1), cameraAt(0.2))
  })

  it('keeps its distance and stays square through a long steered walk', () => {
    let camera = cameraAt(0)
    for (let k = 0; k < 20000; k++) camera = stepCamera(camera, 0.003, Math.sin(k / 700), Math.cos(k / 450))
    const dot = (a: number, b: number): number => camera[a * 3]! * camera[b * 3]! + camera[a * 3 + 1]! * camera[b * 3 + 1]! + camera[a * 3 + 2]! * camera[b * 3 + 2]!
    ;[0, 1, 2].forEach((axis) => expect(dot(axis, axis)).toBeCloseTo(1, 9))
    expect(dot(0, 1)).toBeCloseTo(0, 9)
    expect(dot(0, 2)).toBeCloseTo(0, 9)
    expect(dot(1, 2)).toBeCloseTo(0, 9)
  })

  it('measures a steered frame from where the camera is, and looks ahead at its full turn even when steering has slowed it', () => {
    const camera = walk(cameraAt(0), 0.4, 1, 0)
    const sideways = nebulaFamily.frameMeasure!({ re: 0.5, im: 5 }, 0.4, 0.006, camera, { x: 1, y: 0 })
    const own = nebulaFamily.frameMeasure!({ re: 0.5, im: 5 }, 0.4, 0.006)
    expect(sideways.exposure).not.toBeCloseTo(own.exposure, 3)
    // Steered to a stop, the pace is still a measure of the picture, not at its limit for want of any change.
    const stopped = nebulaFamily.frameMeasure!({ re: 0.5, im: 5 }, 0.4, 0.006, cameraAt(0.4), { x: 0, y: -0.175 })
    expect(stopped.pace).toBeCloseTo(own.pace, 1)
  })

  it('starts the camera the fractal layer keeps on its own path', () => {
    close(nebulaFamily.camera!.start(), cameraAt(0))
    close(nebulaFamily.camera!.step(cameraAt(0), 0.25, 0, 0), cameraAt(0.25))
  })
})

describe('the nebula fold count', () => {
  const point = [0.7, -0.4, 1.3] as const
  it('moves from one count to the next without a jump: a partial fold starts at the count below and ends at the count above', () => {
    for (let folds = 1; folds < 8; folds++) {
      const below = nebulaScene(nebulaShape(0.4, folds), ...point)
      const above = nebulaScene(nebulaShape(0.4, folds + 1), ...point)
      expect(nebulaScene(nebulaShape(0.4, folds + 1e-9), ...point).distance).toBeCloseTo(below.distance, 6)
      expect(nebulaScene(nebulaShape(0.4, folds + 1 - 1e-9), ...point).distance).toBeCloseTo(above.distance, 6)
      expect(above.distance).not.toBeCloseTo(below.distance, 6)
    }
  })

  it('stays within 1 to 8', () => {
    expect(nebulaShape(0.4, 0).folds).toBe(1)
    expect(nebulaShape(0.4, 12).folds).toBe(8)
  })

  it('leaves most of the screen black with a fold or two (marbles), and turns the camera at one steady rate up to 3 folds', () => {
    for (let k = 0; k < 8; k++) expect(nebulaFamily.frameMeasure!({ re: 0.5, im: 3 }, k / 8 + 0.01, 0.006).pace).toBe(1)
    ;[1, 2].forEach((folds) => {
      const exposure = frameExposure(nebulaShape(0.5, folds), 0.3, CAMERA_DISTANCE)
      const lights = pixels.map(([x, y]) => nebulaPixel(nebulaShape(0.5, folds), x, y, 0.3, CAMERA_DISTANCE, STEPS, exposure).light)
      expect(lights.filter((light) => light < 0.05).length).toBeGreaterThan(lights.length * 0.5)
      for (let k = 0; k < 8; k++) {
        expect(nebulaFamily.frameMeasure!({ re: 0.5, im: folds }, k / 8 + 0.01, 0.006).pace).toBe(1)
      }
    })
  })
})

describe('the nebula type', () => {
  const tour = nebulaFamily.tour
  it('starts the tour on 5 folds in the middle of the angles, and keeps the whole tour on the pad', () => {
    expect(tour).toHaveLength(101)
    expect(tour[50]![0]).toBeCloseTo(0.5, 9)
    expect(tour[50]![1]).toBe(5)
    expect(nebulaShape(...tour[50]!).angleXY).toBeCloseTo(0.42, 9)
    expect(nebulaShape(...tour[50]!).angleYZ).toBeCloseTo(0.27, 9)
    const { reMin, reMax, imMin, imMax } = nebulaFamily.mapView
    tour.forEach(([tourRe, tourIm]) => {
      expect(tourRe).toBeGreaterThan(reMin)
      expect(tourRe).toBeLessThan(reMax)
      expect(tourIm).toBeGreaterThan(imMin)
      expect(tourIm).toBeLessThan(imMax)
    })
  })

  it('gives each fold count a share of the tour, fewest at the bottom: 1 fold the bottom 3, the others about 14 each', () => {
    expect(tour[0]![1]).toBe(1)
    expect(tour[1]![1]).toBe(1)
    expect(tour[100]![1]).toBe(8)
    // The middle of each share is its whole count.
    ;[[9, 2], [21, 3], [36, 4], [50, 5], [64, 6], [79, 7], [93, 8]].forEach(([stop, folds]) => expect(tour[stop!]![1]).toBe(folds))
    // The count only ever rises along the tour, and glides between counts over about 4 stops at each boundary.
    tour.slice(1).forEach(([, folds], k) => {
      expect(folds).toBeGreaterThanOrEqual(tour[k]![1])
      expect(folds - tour[k]![1]).toBeLessThan(0.5)
    })
    expect(tour.filter(([, folds]) => folds !== Math.round(folds)).length).toBeLessThan(30)
  })

  it('never jumps the angles from one Morph stop to the next, and stays in the left half of the pad', () => {
    tour.slice(1).forEach(([across], k) => expect(Math.abs(across - tour[k]![0])).toBeLessThan(0.4))
    tour.forEach(([across]) => {
      expect(across).toBeGreaterThanOrEqual(0)
      expect(across).toBeLessThanOrEqual(0.5)
    })
  })

  it('names a shape in the middle of the shares of 2, 5 and 8 folds', () => {
    expect(nebulaFamily.famousShapes.map(({ name, im, tourStop }) => [name, im, tourStop])).toEqual([['Marbles', 2, 9], ['Cells', 5, 50], ['Cloud', 8, 93]])
  })

  it('paints a thumbnail with shape in it: bright billows, dim haze and everything between', () => {
    const counts: number[] = []
    for (let j = 0; j < 20; j++) {
      for (let i = 0; i < 30; i++) counts.push(nebulaFamily.thumbnailPixel!(((i / 29) * 2 - 1) * 1.5, 1 - (j / 19) * 2, 2 / 19, { re: 0.5, im: 5 }))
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
    expect(nebulaFamily.fixedPoint({ re: 0.5, im: 5 }, null).lambdaMag).toBeCloseTo(nebulaFamily.referenceMultiplier!, 9)
  })

  it('scales the audio and drift down on the angles, and never lets them change the fold count', () => {
    expect(nebulaFamily.shapeOffset?.({ re: 0.5, im: 5 }, { re: 0.2, im: -0.1 })).toEqual({ re: expect.closeTo(0.08, 9), im: 0 })
  })
})
