import * as THREE from 'three'
import { afterEach, describe, expect, it } from 'vitest'

import type { AudioSnapshot } from '../audioanalysis/audio-snapshot'
import { AppConfig, configDefaults } from '../config/configDefaults'
import { userHeading } from '../config/heading'
import { layerSections } from '../config/layerSections'
import { userConfig } from '../config/user.config'
import { JuliaVisualizer } from './julia-visualizer'
import { FRAME_POINT } from './shaders/julia-fragment.glsl'

type TestWindow = { config: AppConfig; innerWidth: number; innerHeight: number; addEventListener: () => void; removeEventListener: () => void }

const quiet: AudioSnapshot = { beat: { fresh: false, active: false, value: 0, energy: 0 }, energy: 0, energyAverage: 0, bands: [] }
const FRAME_MS = 16
const LEAN = 0.3

const made: JuliaVisualizer[] = []

/** A fractal with the Rotation speed given, and the angle it is drawn at: the bearing uniform and the lean's. */
const build = (rotationSpeed: number): { viz: JuliaVisualizer; turn: () => number; twist: () => number } => {
  const config = structuredClone(configDefaults)
  config.user.rotationSpeed.value = rotationSpeed
  ;(globalThis as unknown as { window: TestWindow }).window = { config, innerWidth: 1280, innerHeight: 720, addEventListener: () => undefined, removeEventListener: () => undefined }
  const viz = new JuliaVisualizer(layerSections('fractal'))
  viz.init()
  made.push(viz)
  const target = new THREE.WebGLRenderTarget(4, 4)
  let material: THREE.ShaderMaterial | null = null
  // renderTo hands the renderer the scene that holds the fractal's quad: its material is what the uniforms are set on.
  const renderer = {
    setRenderTarget: () => undefined,
    render: (scene: THREE.Scene) => scene.traverseVisible((object) => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.ShaderMaterial) material = object.material
    }),
  }
  let bearing = 0
  const turn = (): number => {
    viz.renderTo(renderer as unknown as THREE.WebGLRenderer, target)
    const drawn: THREE.ShaderMaterial | null = material
    if (!drawn) throw new Error('The fractal drew no quad')
    bearing = drawn.uniforms.uRotation?.value
    return bearing + drawn.uniforms.uLean?.value
  }
  // The bearing alone, which the shaders' Cyclone twist is taken from.
  const twist = (): number => {
    turn()
    return bearing
  }
  return { viz, turn, twist }
}

afterEach(() => {
  made.splice(0).forEach((viz) => viz.dispose())
  userHeading.set(0)
})

describe('JuliaVisualizer lean', () => {
  it('tilts by the same angle, clockwise for a positive one, with Rotation at 0', () => {
    const { viz, turn } = build(0)
    viz.update(FRAME_MS, quiet)
    const before = turn()
    viz.setLean(LEAN)
    viz.update(FRAME_MS, quiet)
    expect(turn() - before).toBeCloseTo(LEAN, 9)
    viz.setLean(-LEAN)
    viz.update(FRAME_MS, quiet)
    expect(turn() - before).toBeCloseTo(-LEAN, 9)
  })

  it('stays out of the Cyclone twist, which is taken from the bearing', () => {
    const { viz, twist } = build(0)
    viz.update(FRAME_MS, quiet)
    const before = twist()
    viz.setLean(LEAN)
    viz.update(FRAME_MS, quiet)
    expect(twist()).toBe(before)
    expect(FRAME_POINT).toContain('uCyclone * 0.7 * sin(uRotation) * cos(r * 2.5) + uLean;')
  })

  it('keeps the Rotation speed, with the tilt added to it', () => {
    const { viz, turn } = build(2)
    viz.update(FRAME_MS, quiet)
    const start = turn()
    viz.setLean(LEAN)
    for (let frame = 0; frame < 10; frame++) viz.update(FRAME_MS, quiet)
    const spun = 2 * userConfig.rotationSpeed_RAD_PER_SEC_PER_UNIT * (10 * FRAME_MS / 1000)
    expect(spun).toBeGreaterThan(0)
    expect(turn() - start).toBeCloseTo(spun + LEAN, 6)
  })

  it('never changes the bearing the Rotation dial draws', () => {
    const { viz } = build(2)
    viz.update(FRAME_MS, quiet)
    const plain = userHeading.angle
    viz.setLean(LEAN)
    viz.update(FRAME_MS, quiet)
    const step = 2 * userConfig.rotationSpeed_RAD_PER_SEC_PER_UNIT * (FRAME_MS / 1000)
    expect(userHeading.angle - plain).toBeCloseTo(step, 9)
  })

  it('still follows a drag on the Rotation dial, by the angle that was dragged', () => {
    const { viz, turn } = build(0)
    viz.setLean(LEAN)
    viz.update(FRAME_MS, quiet)
    const before = turn()
    userHeading.set(userHeading.angle + 0.5)
    viz.update(FRAME_MS, quiet)
    expect(turn() - before).toBeCloseTo(0.5, 9)
    expect(userHeading.angle).toBeCloseTo(userHeading.requested, 9)
  })

  it('draws the plain bearing again once the tilt is 0', () => {
    const { viz, turn } = build(0)
    viz.update(FRAME_MS, quiet)
    const before = turn()
    viz.setLean(LEAN)
    viz.update(FRAME_MS, quiet)
    viz.setLean(0)
    viz.update(FRAME_MS, quiet)
    expect(turn()).toBe(before)
  })
})

describe('JuliaVisualizer tunnel', () => {
  const centerOf = (viz: JuliaVisualizer): { x: number; y: number } => {
    const centers: { x: number; y: number }[] = []
    const renderer: Pick<THREE.WebGLRenderer, 'setRenderTarget' | 'render'> = {
      setRenderTarget: () => undefined,
      render: (scene) => scene.traverseVisible((object) => {
        if (object instanceof THREE.Mesh && object.material instanceof THREE.ShaderMaterial) centers.push(object.material.uniforms.uCenterOffset?.value)
      }),
    }
    viz.renderTo(renderer as THREE.WebGLRenderer, new THREE.WebGLRenderTarget(4, 4))
    const [center] = centers
    if (!center) throw new Error('The fractal drew no quad')
    return { x: center.x, y: center.y }
  }

  it('puts the center where the head is, y up, without the steering seeing it, and back at 0', () => {
    const { viz } = build(0)
    viz.update(FRAME_MS, quiet)
    const before = centerOf(viz)
    const steer = viz.getSteerPosition()
    // Half way to the right edge and to the top, which is a quarter of the screen each.
    viz.setTunnel(0.5, 0.5)
    viz.update(FRAME_MS, quiet)
    expect(centerOf(viz).x).toBeCloseTo(before.x + 0.25, 9)
    expect(centerOf(viz).y).toBeCloseTo(before.y + 0.25, 9)
    expect(viz.getSteerPosition()).toEqual(steer)
    viz.setTunnel(0, 0)
    viz.update(FRAME_MS, quiet)
    expect(centerOf(viz)).toEqual(before)
  })
})
