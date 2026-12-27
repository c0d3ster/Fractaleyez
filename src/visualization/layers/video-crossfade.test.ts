import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LayersConfigSection } from '../../config/configDefaults'
import { configDefaults } from '../../config/configDefaults'
import { LIVE_CLIP } from '../../config/video.config'
import { CAMERA_LINGER_MS } from '../camera-source'
import { LayerCompositor } from './compositor'
import { VideoLayer } from './video-layer'
import { focusAt } from './clip-focus'

vi.mock('../../config/visualizer.config', async (original) => ({ ...(await original<object>()), getParticleCrossfadeDurationMs: (): number => 1000 }))

const FRAME_MS = 100
// The crossfade is 1000 ms, so it is over well within this many frames.
const FADE_FRAMES = 15

type OnFrame = (now: number, metadata: { mediaTime: number }) => void

/** A <video> that always has a frame to copy; the test says when a new one comes. */
const createFakeVideo = () => {
  const video = {
    style: {},
    readyState: 4,
    paused: false,
    duration: Number.POSITIVE_INFINITY,
    currentTime: 0,
    srcObject: null,
    play: vi.fn(async () => undefined),
    pause: vi.fn(),
    load: vi.fn(),
    remove: vi.fn(),
    removeAttribute: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    onFrame: (_now: number, _metadata: { mediaTime: number }): void => undefined,
    requestVideoFrameCallback: (callback: OnFrame): number => {
      video.onFrame = callback
      return 1
    },
    cancelVideoFrameCallback: (): void => {
      video.onFrame = () => undefined
    },
  }
  return video
}
type FakeVideo = ReturnType<typeof createFakeVideo>

let videos: FakeVideo[] = []
let stops: ReturnType<typeof vi.fn>[] = []
let layers: VideoLayer[] = []
let clock = 0

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
const openCamera = async (): Promise<unknown> => {
  const track = { stop: vi.fn(), addEventListener: () => undefined }
  stops.push(track.stop)
  return { getTracks: () => [track], getVideoTracks: () => [track] }
}
const frameOf = (video?: FakeVideo): void => {
  clock += FRAME_MS
  video?.onFrame(clock, { mediaTime: clock / 1000 })
}
/** Whether the layer has handed over from this one: it stops a clip or camera only then. */
const isLeft = (video?: FakeVideo): boolean => (video?.pause.mock.calls.length ?? 0) > 0

const metaAt = (opacity: number): LayersConfigSection['meta'] => {
  const { meta } = configDefaults.layers
  const { video } = meta
  return { ...meta, video: { ...video, enabled: { ...video.enabled, value: true }, opacity: { ...video.opacity, value: opacity } } }
}

/**
 * A Video layer on these clips, drawn by the compositor as the pipeline does each frame (see stepPeople): where to look for people is asked
 * first, then the mask's picture is handed back, then the layers are drawn. The mask is made up, of whatever `maskOf` says.
 */
const makeScene = (clips: string[], startOpacity: number) => {
  const renderer: THREE.WebGLRenderer = Object.assign(Object.create(null), {
    getDrawingBufferSize: (size: THREE.Vector2) => size.set(4, 4),
    setRenderTarget: vi.fn(),
    setClearColor: vi.fn(),
    clear: vi.fn(),
    initTexture: vi.fn(),
    render: vi.fn(),
    // What a trail asks of the renderer.
    autoClear: true,
    getClearAlpha: () => 1,
    getClearColor: (color: THREE.Color) => color,
    compileAsync: async () => undefined,
  })
  const sections = { ...configDefaults, video: { ...configDefaults.video, clips }, people: structuredClone(configDefaults.people) }
  const layer: VideoLayer = new VideoLayer(renderer, sections, true, { compileSpill: () => compositor.compileSpill() })
  layers.push(layer)
  const compositor: LayerCompositor = new LayerCompositor(renderer, new Map([['video', layer]]), { isJoined: () => true })
  const picture = new THREE.Texture()
  const scene = {
    layer,
    people: sections.people,
    /** The program the composite is drawn with: the plain one, or the one that also shows a layer's spill. */
    hasSpill: (): boolean => 'uSpill' in (compositor.getScene().children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material.uniforms,
    opacity: startOpacity,
    /** How many people the mask finds, 0 or 1. */
    found: 0,
    /** With false the mask stays on what it was made from last, as while the model is busy. */
    maskFollows: true,
    maskClip: null as HTMLVideoElement | null,
    frames: (count = 1): void => {
      for (let i = 0; i < count; i++) {
        videos.forEach((video) => frameOf(video))
        const source = layer.getPeopleSource()
        if (scene.maskFollows) scene.maskClip = source?.kind === 'clip' ? source.video : null
        layer.setPeopleView(source && { picture, mask: picture, clip: scene.maskClip, strength: scene.found, arrivedAt: clock, isSaved: false })
        layer.stepOutline(FRAME_MS)
        compositor.renderLayers(FRAME_MS, Object.create(null), ['video'], metaAt(scene.opacity))
      }
    },
    /** How often the layer was drawn. */
    draws: (): number => vi.mocked(renderer.render).mock.calls.length,
    select: (next: string[]): FakeVideo | undefined => {
      sections.video.clips = next
      vi.mocked(window.addEventListener).mock.calls
        .filter(([type]) => type === 'videoClipsChanged')
        .forEach(([, listener]) => typeof listener === 'function' && listener(new CustomEvent('videoClipsChanged', { detail: { clips: next } })))
      return videos.at(-1)
    },
  }
  return scene
}

beforeEach(() => {
  videos = []
  stops = []
  layers = []
  clock = 0
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(openCamera), enumerateDevices: async () => [], addEventListener: () => undefined } })
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), setTimeout, clearTimeout, config: configDefaults })
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    body: { appendChild: vi.fn() },
    createElement: () => {
      const video = createFakeVideo()
      videos.push(video)
      return video
    },
  })
})

afterEach(() => {
  vi.useRealTimers()
  layers.forEach((layer) => layer.dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Video at 0% opacity: changing what it shows', () => {
  it('moves the mask from one clip to the next', () => {
    const scene = makeScene(['dancer.mp4'], 0)
    const [first] = videos
    scene.frames(3)
    const second = scene.select(['earth.mp4'])
    scene.frames(FADE_FRAMES)
    expect(scene.draws()).toBe(0)
    expect(isLeft(first)).toBe(true)
    expect(scene.layer.getPeopleSource()).toMatchObject({ kind: 'clip', video: second, isCameraNext: false })
  })

  it('moves the mask from the camera to a clip, and lets go of the camera 10 seconds later', async () => {
    const scene = makeScene([LIVE_CLIP], 0)
    await flush()
    scene.frames(3)
    expect(scene.layer.getPeopleSource()).toEqual({ kind: 'camera' })
    vi.useFakeTimers()
    const clip = scene.select(['dancer.mp4'])
    scene.frames(FADE_FRAMES)
    expect(scene.draws()).toBe(0)
    expect(scene.layer.getPeopleSource()).toMatchObject({ kind: 'clip', video: clip })
    vi.advanceTimersByTime(CAMERA_LINGER_MS - 1)
    expect(stops[0]).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(stops[0]).toHaveBeenCalledOnce()
  })

  it('moves the mask from a clip to the camera', async () => {
    const scene = makeScene(['dancer.mp4'], 0)
    const [clip] = videos
    scene.frames(3)
    scene.select([LIVE_CLIP])
    expect(scene.layer.getPeopleSource()).toMatchObject({ kind: 'clip', video: clip, isCameraNext: true })
    await flush()
    scene.frames(FADE_FRAMES)
    expect(scene.draws()).toBe(0)
    expect(isLeft(clip)).toBe(true)
    expect(scene.layer.getPeopleSource()).toEqual({ kind: 'camera' })
    expect(stops[0]).not.toHaveBeenCalled()
  })

  it('finishes a fade through black that the opacity reached 0% in the middle of', () => {
    const scene = makeScene(['dancer.mp4'], 1)
    const [first] = videos
    scene.found = 1
    scene.frames(FADE_FRAMES)
    // The next clip's mask is not there yet, so the fade stays black halfway while the layer fades out.
    scene.maskFollows = false
    scene.select(['earth.mp4'])
    scene.opacity = 0
    scene.frames(10)
    expect(isLeft(first)).toBe(false)
    const drawn = scene.draws()
    scene.maskFollows = true
    scene.frames(FADE_FRAMES)
    expect(scene.draws()).toBe(drawn)
    expect(isLeft(first)).toBe(true)
  })

  it('takes as many frames over a crossfade as when it is drawn', () => {
    const framesToChange = (opacity: number): number => {
      const scene = makeScene(['dancer.mp4'], opacity)
      const first = videos.at(-1)
      scene.frames(FADE_FRAMES)
      scene.select(['earth.mp4'])
      let frames = 0
      while (!isLeft(first) && frames < 100) {
        scene.frames()
        frames++
      }
      return frames
    }
    const drawn = framesToChange(1)
    expect(drawn).toBeGreaterThanOrEqual(10)
    expect(framesToChange(0)).toBe(drawn)
  })
})

describe('the crop', () => {
  const PORTRAIT = { innerWidth: 390, innerHeight: 844 }
  const mapOf = (layer: VideoLayer): THREE.Texture => (Reflect.get(layer, 'currentMaterial') as THREE.MeshBasicMaterial).map as THREE.Texture

  it('fills a phone with each clip in its own shape, around the dancer as she moves, and leaves the galaxy stretched', () => {
    Object.assign(window, PORTRAIT)
    const cropOf = (clip: string, seconds: number): { width: number; middle: number } => {
      const { layer, frames } = makeScene([clip], 1)
      Object.assign(videos.at(-1) ?? {}, { videoWidth: 1920, videoHeight: 1080, currentTime: seconds })
      frames()
      const { repeat, offset } = mapOf(layer)
      return { width: repeat.x, middle: offset.x + repeat.x / 2 }
    }
    const share = 390 / 844 / (16 / 9)
    expect(cropOf('shuffling.mp4', 3)).toEqual({ width: expect.closeTo(share), middle: expect.closeTo(focusAt('shuffling.mp4', 3) ?? NaN) })
    expect(cropOf('shuffling.mp4', 12).middle).toBeCloseTo(focusAt('shuffling.mp4', 12) ?? NaN)
    expect(cropOf('earth.mp4', 3)).toEqual({ width: expect.closeTo(share), middle: expect.closeTo(0.5) })
    expect(cropOf('galaxy.mp4', 3)).toEqual({ width: 1, middle: 0.5 })
  })

  it('reads the mask with the same crop as the picture', () => {
    Object.assign(window, PORTRAIT)
    const scene = makeScene(['shuffling.mp4'], 1)
    scene.found = 1
    Object.assign(videos.at(-1) ?? {}, { videoWidth: 1920, videoHeight: 1080, currentTime: 5 })
    scene.frames(3)
    const { x, width } = scene.layer.getPeopleCrop()
    const { repeat, offset } = mapOf(scene.layer)
    expect([offset.x, repeat.x]).toEqual([x, width])
  })
})

describe('Video with a trail', () => {
  it('has no trail, and draws as it always did, with Trail off', () => {
    const scene = makeScene(['dancer.mp4'], 1)
    scene.found = 1
    scene.frames(5)
    expect(scene.layer.drawsTrail()).toBe(false)
    expect(scene.layer.getRegionSpill()).toBeNull()
    expect(scene.hasSpill()).toBe(false)
    // The redraw gate still holds: a picture that has not changed is not drawn again.
    expect(scene.draws()).toBeLessThan(5)
  })

  it('draws a trail on a clip once its programs have compiled, without opening the camera', async () => {
    const scene = makeScene(['dancer.mp4'], 1)
    scene.found = 1
    scene.people.trail.value = 'smear'
    scene.frames(2)
    expect(scene.layer.drawsTrail()).toBe(false)
    await flush()
    scene.frames(3)
    expect(scene.layer.drawsTrail()).toBe(true)
    // It shows off the layer's region too: the compositor draws with the spill's program.
    expect(scene.layer.getRegionSpill()).not.toBeNull()
    expect(scene.hasSpill()).toBe(true)
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
  })

  it('draws one on the live camera', async () => {
    const scene = makeScene([LIVE_CLIP], 1)
    await flush()
    scene.found = 1
    scene.people.trail.value = 'color'
    scene.frames(2)
    await flush()
    scene.frames(FADE_FRAMES)
    expect(scene.layer.drawsTrail()).toBe(true)
    expect(scene.layer.getRegionSpill()).not.toBeNull()
  })

  it('fades out with nobody in the picture, and stays ready for them', async () => {
    const scene = makeScene(['dancer.mp4'], 1)
    scene.found = 1
    scene.people.trail.value = 'echoes'
    scene.frames(2)
    await flush()
    scene.frames(FADE_FRAMES)
    scene.found = 0
    scene.frames(FADE_FRAMES)
    expect(scene.layer.getRegionSpill()).toBeNull()
    expect(scene.hasSpill()).toBe(false)
    expect(scene.layer.drawsTrail()).toBe(true)
  })

  it('takes the trail out with its clip, so none is left over the black middle of a change', async () => {
    const scene = makeScene(['dancer.mp4'], 1)
    scene.found = 1
    scene.people.trail.value = 'echoes'
    scene.frames(2)
    await flush()
    scene.frames(FADE_FRAMES)
    expect(scene.layer.getRegionSpill()).not.toBeNull()
    // The next clip's mask is not there yet, so the fade waits black halfway.
    scene.maskFollows = false
    scene.select(['earth.mp4'])
    scene.frames(7)
    expect(scene.layer.getRegionSpill()).toBeNull()
  })

  it('keeps the mask for a trail while Video fades to 0% opacity, not once it is there, and draws it again after', async () => {
    const scene = makeScene(['dancer.mp4'], 1)
    scene.found = 1
    scene.people.trail.value = 'echoes'
    scene.frames(2)
    await flush()
    scene.frames(FADE_FRAMES)
    scene.opacity = 0
    scene.frames(2)
    expect(scene.layer.drawsTrail()).toBe(true)
    scene.frames(FADE_FRAMES)
    expect(scene.layer.drawsTrail()).toBe(false)
    scene.opacity = 1
    scene.frames(FADE_FRAMES)
    expect(scene.layer.drawsTrail()).toBe(true)
    expect(scene.layer.getRegionSpill()).not.toBeNull()
  })

  it('keeps the mask in use while a trail that was turned off fades out, then frees it', async () => {
    const dispose = vi.spyOn(THREE.WebGLRenderTarget.prototype, 'dispose')
    const scene = makeScene(['dancer.mp4'], 1)
    scene.found = 1
    scene.people.trail.value = 'echoes'
    scene.frames(2)
    await flush()
    scene.frames(FADE_FRAMES)
    scene.people.trail.value = 'off'
    scene.frames(2)
    expect(scene.layer.drawsTrail()).toBe(true)
    expect(dispose).not.toHaveBeenCalled()
    scene.frames(FADE_FRAMES)
    expect(scene.layer.drawsTrail()).toBe(false)
    expect(scene.layer.getRegionSpill()).toBeNull()
    expect(scene.hasSpill()).toBe(false)
    expect(dispose).toHaveBeenCalled()
  })
})
