import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LIVE_CLIP } from '../../config/video.config'
import { configDefaults } from '../../config/configDefaults'
import { CameraSource, cameraSource } from '../camera-source'
import { VideoLayer } from '../layers/video-layer'
import type { QualityTier } from '../../config/quality.config'
import { QualityController } from '../quality-controller'
import { CAMERA_KEEP_MS, CAMERA_WAIT_MS, MODEL_KEEP_MS, PeopleRegions, PeopleSource } from './people-regions'
import { ModelPicker } from './model-picker'
import type { ClipOutlines } from './outline-file'
import { SavedOutlines } from './saved-outlines'
import { createLightPersonMask, WorkerPersonMask } from './worker-person-mask'

const FRAME_MS = 16

type OnFrame = (now: number, metadata: { mediaTime: number }) => void

/** A <video> on the camera; the test says when it has a new picture. */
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

class FakeVideoFrame {
  close = vi.fn()
  readonly timestamp = clock * 1000
  constructor(readonly image: FakeVideo) {}
}

type FakeWorker = { postMessage: ReturnType<typeof vi.fn>; terminate: ReturnType<typeof vi.fn>; onmessage: (event: { data: unknown }) => void }

let videos: FakeVideo[] = []
let workers: FakeWorker[] = []
let tracks: { stop: ReturnType<typeof vi.fn>; end: () => void }[] = []
let getUserMedia = vi.fn()
let clock = 0
let running: PeopleRegions[] = []
let layers: VideoLayer[] = []

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))
const openCamera = async (): Promise<unknown> => {
  let end = (): void => undefined
  const track = { stop: vi.fn(), addEventListener: (_type: string, listener: () => void) => { end = listener } }
  tracks.push({ stop: track.stop, end: () => end() })
  return { getTracks: () => [track], getVideoTracks: () => [track] }
}
const answer = (data: unknown): void => workers.at(-1)?.onmessage({ data })
const sent = (): FakeVideoFrame[] =>
  (workers.at(-1)?.postMessage.mock.calls ?? []).map(([request]) => request).filter(({ type }) => type === 'frame').map(({ frame }) => frame)
const answerNewest = (value = 255): void =>
  answer({ type: 'mask', frame: sent().at(-1), mask: { data: new Uint8Array(4).fill(value), width: 2, height: 2 }, people: [] })
/** Every <video> on the camera gets its next picture. */
const newPicture = (): void => {
  clock += FRAME_MS
  videos.forEach((video) => video.onFrame(clock, { mediaTime: clock / 1000 }))
}

const makeRegions = (): PeopleRegions => {
  const regions = new PeopleRegions({ mask: new WorkerPersonMask('https://files.test'), now: () => clock })
  running.push(regions)
  return regions
}
const upload = vi.fn()
const step = (regions: PeopleRegions, isInUse = true, deltaTime = FRAME_MS, source: PeopleSource | null = { kind: 'camera' }): ReturnType<PeopleRegions['step']> =>
  regions.step(isInUse, deltaTime, upload, source)

/** Regions in use, with the model ready and the camera on. */
const startReady = async (): Promise<PeopleRegions> => {
  const regions = makeRegions()
  step(regions)
  answer({ type: 'ready' })
  step(regions)
  await flush()
  return regions
}

/** A Video layer on the camera, and what it draws: the picture on its quad, each time it draws. */
const makeVideoLayer = () => {
  const drawn: unknown[] = []
  const render = (scene: THREE.Scene): void => {
    const [quad] = scene.children
    if (quad instanceof THREE.Mesh) drawn.push(quad.material.map.image)
  }
  const renderer: THREE.WebGLRenderer = Object.assign(Object.create(null), { setRenderTarget: vi.fn(), setClearColor: vi.fn(), clear: vi.fn(), render })
  const layer = new VideoLayer(renderer, { ...configDefaults, video: { ...configDefaults.video, clips: [LIVE_CLIP] } }, true)
  layers.push(layer)
  const target = new THREE.WebGLRenderTarget(4, 4)
  const draw = (regions: PeopleRegions, isInUse = true, deltaTime = FRAME_MS): ReturnType<typeof step> => {
    const view = step(regions, isInUse, deltaTime)
    layer.setPeopleView(view)
    layer.update(deltaTime)
    layer.render(target)
    return view
  }
  return { drawn, draw }
}

beforeEach(() => {
  videos = []
  workers = []
  tracks = []
  running = []
  layers = []
  clock = 0
  upload.mockClear()
  getUserMedia = vi.fn(openCamera)
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia, enumerateDevices: async () => [], addEventListener: () => undefined } })
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), config: configDefaults })
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    body: { appendChild: vi.fn() },
    createElement: () => {
      const video = createFakeVideo()
      videos.push(video)
      return video
    },
  })
  // eslint-disable-next-line prefer-arrow/prefer-arrow-functions -- called with `new`, which an arrow function cannot be
  vi.stubGlobal('Worker', vi.fn(function () {
    const worker: FakeWorker = { postMessage: vi.fn(), terminate: vi.fn(), onmessage: () => undefined }
    workers.push(worker)
    return worker
  }))
  vi.stubGlobal('VideoFrame', FakeVideoFrame)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.useRealTimers()
  running.forEach((regions) => regions.stop())
  layers.forEach((layer) => layer.dispose())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('PeopleRegions: what starts it', () => {
  it('is starting from the first frame a region is in use until its first mask', async () => {
    const regions = makeRegions()
    expect(regions.isStarting()).toBe(false)
    step(regions)
    expect(regions.isStarting()).toBe(true)
    answer({ type: 'ready' })
    step(regions)
    await flush()
    newPicture()
    step(regions)
    expect(regions.isStarting()).toBe(true)
    answerNewest()
    step(regions)
    expect(regions.isStarting()).toBe(false)
  })

  it('stops counting as starting when the model fails or the camera stays unanswered', async () => {
    const failed = makeRegions()
    step(failed)
    answer({ type: 'failed', reason: 'no-webgpu', message: 'This browser has no WebGPU' })
    step(failed)
    expect(failed.isStarting()).toBe(false)
    getUserMedia.mockReturnValue(new Promise(() => undefined))
    const unanswered = await startReady()
    expect(unanswered.isStarting()).toBe(true)
    for (let waited = 0; waited <= CAMERA_WAIT_MS; waited += 200) step(unanswered, true, 200)
    expect(unanswered.isStarting()).toBe(false)
  })

  it('asks for no model and no camera while no region is in use', () => {
    const regions = makeRegions()
    regions.retry()
    expect(step(regions, false)).toBeNull()
    expect([workers.length, getUserMedia.mock.calls.length, regions.getState().phase]).toEqual([0, 0, 'off'])
  })

  it('starts by itself as soon as a region is in use, as when a preset with one loads, with the camera off and nothing downloaded', async () => {
    const regions = makeRegions()
    step(regions)
    expect([workers.length, regions.getState().phase]).toEqual([1, 'starting'])
    answer({ type: 'ready' })
    step(regions)
    await flush()
    expect(getUserMedia).toHaveBeenCalledOnce()
  })

  it('stays ready when a region is clicked off, and shows the next mask without starting over', async () => {
    const regions = await startReady()
    newPicture()
    step(regions)
    answerNewest()
    expect(step(regions)).not.toBeNull()
    expect(step(regions, false)).toBeNull()
    expect(regions.getState()).toMatchObject({ phase: 'off', usesCamera: true })
    // No picture is looked at while no region is in use.
    newPicture()
    step(regions, false)
    expect(sent()).toHaveLength(1)
    // Nor is the old one drawn again.
    expect(step(regions)).toBeNull()
    answerNewest()
    expect(step(regions)).not.toBeNull()
    expect([workers.length, getUserMedia.mock.calls.length, tracks[0]?.stop.mock.calls.length]).toEqual([1, 1, 0])
  })

  it('lets go of the camera, then the model, once no region has been in use for a while', async () => {
    const regions = await startReady()
    vi.useFakeTimers()
    step(regions, false)
    vi.advanceTimersByTime(CAMERA_KEEP_MS - 1)
    expect(tracks[0]?.stop).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(tracks[0]?.stop).toHaveBeenCalledOnce()
    expect([workers[0]?.terminate.mock.calls.length, regions.getState().usesCamera]).toEqual([0, false])
    vi.advanceTimersByTime(MODEL_KEEP_MS - CAMERA_KEEP_MS)
    expect(workers[0]?.terminate).toHaveBeenCalledOnce()
  })

  it('keeps the camera when a region comes back in time', async () => {
    const regions = await startReady()
    vi.useFakeTimers()
    step(regions, false)
    vi.advanceTimersByTime(CAMERA_KEEP_MS - 1)
    step(regions)
    vi.advanceTimersByTime(MODEL_KEEP_MS)
    expect([workers[0]?.terminate.mock.calls.length, tracks[0]?.stop.mock.calls.length]).toEqual([0, 0])
  })

  it('asks for the camera only once the GPU has passed its check', async () => {
    const regions = makeRegions()
    step(regions)
    expect(getUserMedia).not.toHaveBeenCalled()
    answer({ type: 'progress', loaded: 25, total: 100 })
    step(regions)
    expect(getUserMedia).toHaveBeenCalledOnce()
    expect(regions.getState()).toMatchObject({ phase: 'downloading', percent: 25 })
    await flush()
    step(regions)
    expect(regions.getState().usesCamera).toBe(true)
  })
})

describe('PeopleRegions: a hold', () => {
  const watch = (hold: { ready: Promise<void> }): { isReady: boolean } => {
    const seen = { isReady: false }
    void hold.ready.then(() => {
      seen.isReady = true
    })
    return seen
  }

  it('gets the regions ready with none in use, says when, and leaves the picture alone', async () => {
    const regions = makeRegions()
    const hold = regions.hold('camera')
    const seen = watch(hold)
    step(regions, false)
    answer({ type: 'ready' })
    step(regions, false)
    await flush()
    newPicture()
    step(regions, false)
    expect(seen.isReady).toBe(false)
    answerNewest()
    expect(step(regions, false)).toBeNull()
    await flush()
    expect([seen.isReady, regions.getState().phase]).toEqual([true, 'on'])
    // The layers take over in the same frame it is released, with the mask that is there.
    hold.release()
    expect(step(regions)).not.toBeNull()
    expect(workers).toHaveLength(1)
  })

  it('stops waiting when the regions cannot run', async () => {
    const regions = makeRegions()
    const seen = watch(regions.hold('camera'))
    step(regions, false)
    answer({ type: 'failed', reason: 'no-webgpu', message: 'no-webgpu' })
    step(regions, false)
    await flush()
    expect(seen.isReady).toBe(true)
  })

  it('stops waiting for a camera nobody answers for', async () => {
    getUserMedia.mockReturnValue(new Promise(() => undefined))
    const regions = makeRegions()
    const seen = watch(regions.hold('camera'))
    step(regions, false)
    answer({ type: 'ready' })
    for (let ms = 0; ms < CAMERA_WAIT_MS - 200; ms += 100) step(regions, false, 100)
    await flush()
    expect(seen.isReady).toBe(false)
    for (let ms = 0; ms < 400; ms += 100) step(regions, false, 100)
    await flush()
    expect(seen.isReady).toBe(true)
  })

  it('lets go after a while once it is released unused', async () => {
    const regions = makeRegions()
    const hold = regions.hold('camera')
    const seen = watch(hold)
    step(regions, false)
    vi.useFakeTimers()
    hold.release()
    step(regions, false)
    vi.advanceTimersByTime(MODEL_KEEP_MS)
    expect(workers[0]?.terminate).toHaveBeenCalledOnce()
    vi.useRealTimers()
    await flush()
    expect(seen.isReady).toBe(true)
  })
})

describe('PeopleRegions: waiting for an effect to show', () => {
  const watch = (regions: PeopleRegions): { isShown: boolean | null } => {
    const seen: { isShown: boolean | null } = { isShown: null }
    void regions.whenShown().then((isShown) => {
      seen.isShown = isShown
    })
    return seen
  }

  it('waits for the model and the camera, until the first mask', async () => {
    const regions = makeRegions()
    const seen = watch(regions)
    step(regions, false)
    step(regions)
    answer({ type: 'progress', loaded: 25, total: 100 })
    for (let ms = 0; ms <= CAMERA_WAIT_MS * 2; ms += 200) step(regions, true, 200)
    answer({ type: 'ready' })
    step(regions)
    await flush()
    newPicture()
    step(regions)
    await flush()
    expect(seen.isShown).toBeNull()
    answerNewest()
    step(regions)
    await flush()
    expect(seen.isShown).toBe(true)
    // With the people on screen already, the next effect shows at once.
    const next = watch(regions)
    step(regions)
    await flush()
    expect(next.isShown).toBe(true)
  })

  it('says no when the model fails, and yes after another try that works', async () => {
    const regions = makeRegions()
    const seen = watch(regions)
    step(regions)
    answer({ type: 'failed', reason: 'download', message: 'offline' })
    step(regions)
    await flush()
    expect(seen.isShown).toBe(false)
    regions.retry()
    const again = watch(regions)
    step(regions)
    await flush()
    expect(again.isShown).toBeNull()
    answer({ type: 'ready' })
    step(regions)
    await flush()
    newPicture()
    step(regions)
    answerNewest()
    step(regions)
    await flush()
    expect(again.isShown).toBe(true)
  })

  it('says no when the camera is blocked', async () => {
    getUserMedia.mockRejectedValue(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }))
    const regions = makeRegions()
    const seen = watch(regions)
    step(regions)
    answer({ type: 'ready' })
    step(regions)
    await flush()
    step(regions)
    await flush()
    expect([seen.isShown, regions.getState().phase]).toEqual([false, 'failed'])
  })

  it('gives up on a camera nobody answers for, and on a look that has nobody to look for', async () => {
    getUserMedia.mockReturnValue(new Promise(() => undefined))
    const unanswered = await startReady()
    const unused = makeRegions()
    const seen = [watch(unanswered), watch(unused)]
    for (let ms = 0; ms < CAMERA_WAIT_MS - 200; ms += 200) {
      step(unanswered, true, 200)
      step(unused, true, 200, null)
    }
    await flush()
    expect(seen.map(({ isShown }) => isShown)).toEqual([null, null])
    for (let ms = 0; ms < 400; ms += 200) {
      step(unanswered, true, 200)
      step(unused, true, 200, null)
    }
    await flush()
    expect(seen.map(({ isShown }) => isShown)).toEqual([false, false])
  })
})

describe('PeopleRegions: offline', () => {
  it('tries again when the network is back', async () => {
    const mask = new WorkerPersonMask('https://files.test')
    const prepare = vi.spyOn(mask, 'prepareOffline').mockResolvedValueOnce(false).mockResolvedValue(true)
    await new PeopleRegions({ mask }).prepareOffline()
    const [type, retry] = vi.mocked(window.addEventListener).mock.lastCall ?? []
    expect(type).toBe('online')
    if (typeof retry === 'function') retry(new Event('online'))
    await flush()
    expect(prepare).toHaveBeenCalledTimes(2)
  })
})

describe('PeopleRegions: the camera picture', () => {
  it('changes only together with its mask while a region is in use, and is live otherwise', async () => {
    const { drawn, draw } = makeVideoLayer()
    const regions = await startReady()
    const [live] = videos
    newPicture()
    expect(draw(regions)).toBeNull()
    expect(drawn.at(-1)).toBe(live)
    answerNewest()
    const [first] = sent()
    expect(draw(regions)?.strength).toBe(1)
    expect(drawn.at(-1)).toBe(first)

    // New camera pictures come, but none shows until its mask is there.
    newPicture()
    draw(regions)
    newPicture()
    draw(regions)
    const drawnBefore = drawn.length
    newPicture()
    draw(regions)
    expect([drawn.length, drawn.at(-1)]).toEqual([drawnBefore, first])
    answerNewest()
    draw(regions)
    expect(drawn.at(-1)).toBe(sent()[1])

    draw(regions, false)
    expect(drawn.at(-1)).toBe(live)
  })

  it('goes back to live when the worker stops answering', async () => {
    const { drawn, draw } = makeVideoLayer()
    const regions = await startReady()
    newPicture()
    draw(regions)
    answerNewest()
    draw(regions)
    for (let ms = 0; ms <= 2200; ms += 100) {
      newPicture()
      draw(regions, true, 100)
    }
    expect(drawn.at(-1)).toBe(videos[0])
    expect([draw(regions), regions.getState()]).toMatchObject([null, { phase: 'failed', usesCamera: false }])
  })

  it('is on the GPU before its frame is released, and every replaced frame is released once', async () => {
    const regions = await startReady()
    for (let i = 0; i < 3; i++) {
      newPicture()
      step(regions)
      answerNewest()
      upload.mockImplementationOnce(() => expect(sent()[i]?.close).not.toHaveBeenCalled())
      step(regions)
    }
    expect(upload).toHaveBeenCalledTimes(3)
    expect(sent().map(({ close }) => close.mock.calls.length)).toEqual([1, 1, 0])
    const frames = sent()
    step(regions, false)
    expect(frames.map(({ close }) => close.mock.calls.length)).toEqual([1, 1, 1])
  })

  it('releases every frame of a long run, and keeps one mask texture', async () => {
    const regions = await startReady()
    const textures = new Set<unknown>()
    let mostHeld = 0
    for (let i = 0; i < 5000; i++) {
      newPicture()
      step(regions)
      const held = sent().slice(-4).filter(({ close }) => close.mock.calls.length === 0).length
      mostHeld = Math.max(mostHeld, held)
      answerNewest()
      textures.add(step(regions)?.mask)
    }
    expect([sent().length, mostHeld, textures.size]).toEqual([5000, 2, 1])
    const frames = sent()
    step(regions, false)
    expect(frames.every(({ close }) => close.mock.calls.length === 1)).toBe(true)
  })

  it('makes no second mask of the same camera picture', async () => {
    const regions = await startReady()
    newPicture()
    step(regions)
    answerNewest()
    step(regions)
    step(regions)
    expect(sent()).toHaveLength(1)
  })
})

describe('PeopleRegions: the camera', () => {
  it('is shared with the Video layer, so it asks once, and stays on for that layer after the regions let go', async () => {
    const regions = await startReady()
    const release = cameraSource.acquire(() => undefined, () => undefined)
    await flush()
    expect(getUserMedia).toHaveBeenCalledOnce()
    vi.useFakeTimers()
    step(regions, false)
    vi.advanceTimersByTime(MODEL_KEEP_MS)
    expect([workers[0]?.terminate.mock.calls.length, tracks[0]?.stop.mock.calls.length]).toEqual([1, 0])
    release()
    expect(tracks[0]?.stop).toHaveBeenCalledOnce()
  })

  it('draws every region as Everywhere when it is blocked, and tries again on a click', async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
    const regions = await startReady()
    expect(step(regions)).toBeNull()
    expect(regions.getState()).toEqual({ phase: 'failed', percent: 0, message: 'Camera access was blocked', usesCamera: false, isCameraFailure: true })
    regions.retry()
    await flush()
    newPicture()
    step(regions)
    answerNewest()
    expect(step(regions)).not.toBeNull()
    expect(regions.getState()).toMatchObject({ phase: 'on', usesCamera: true })
  })

  it('stays failed while a busy camera is only being retried, until it is asked again', async () => {
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error('busy'), { name: 'NotReadableError' }))
    const regions = await startReady()
    step(regions)
    const failed = regions.getState()
    expect(failed.phase).toBe('failed')
    getUserMedia.mockImplementationOnce(() => new Promise(() => undefined))
    cameraSource.retry()
    expect(cameraSource.getState().status).toBe('starting')
    step(regions)
    expect(regions.getState()).toBe(failed)
    regions.retry()
    step(regions)
    expect(regions.getState().phase).toBe('starting')
  })

  it('keeps asking a paused capture video to play, a couple of seconds apart', async () => {
    const regions = await startReady()
    const [video] = videos
    video?.play.mockClear()
    video?.play.mockRejectedValue(new Error('not allowed'))
    // No first picture, then one and no more: both are stalls.
    for (let ms = 0; ms < 4500; ms += 100) step(regions, true, 100)
    expect(video?.play).toHaveBeenCalledTimes(2)
    newPicture()
    video?.play.mockClear()
    for (let ms = 0; ms < 6500; ms += 100) step(regions, true, 100)
    expect(video?.play).toHaveBeenCalledTimes(3)
  })

  it('shows no mask of the old camera after a switch, and recovers on the new one', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined })
    const regions = await startReady()
    newPicture()
    step(regions)
    answerNewest()
    newPicture()
    expect(step(regions)).not.toBeNull()
    cameraSource.setDevice('other')
    expect(step(regions)).toBeNull()
    // The mask that was being made of the old camera's picture.
    answerNewest()
    await flush()
    expect(step(regions)).toBeNull()
    newPicture()
    step(regions)
    answerNewest()
    expect(step(regions)).not.toBeNull()
    cameraSource.setDevice(null)
  })

  it('has no view while the camera is unplugged', async () => {
    const regions = await startReady()
    newPicture()
    step(regions)
    answerNewest()
    expect(step(regions)).not.toBeNull()
    tracks[0]?.end()
    expect(step(regions)).toBeNull()
    expect(regions.getState().phase).toBe('failed')
  })
})

describe('PeopleRegions: people in a clip', () => {
  /** A Video layer playing these clips; the test gives a clip's <video> its next frame. */
  const makeClipLayer = (clips: string[]) => {
    const maps: { current: unknown; incoming: unknown; versions: (number | undefined)[]; opacities: number[] }[] = []
    const render = (scene: THREE.Scene): void => {
      const [current, incoming] = scene.children.map((quad) => (quad instanceof THREE.Mesh ? quad.material.map : null))
      const [bottom, top] = scene.children.map((quad) => (quad instanceof THREE.Mesh ? quad.material : null))
      maps.push({ current: current?.image, incoming: incoming?.image, versions: [current?.version, incoming?.version], opacities: [bottom?.color.r ?? 0, top?.opacity ?? 0] })
    }
    const renderer: THREE.WebGLRenderer = Object.assign(Object.create(null), { setRenderTarget: vi.fn(), setClearColor: vi.fn(), clear: vi.fn(), initTexture: vi.fn(), render })
    const sections = { ...configDefaults, video: { ...configDefaults.video, clips } }
    const layer = new VideoLayer(renderer, sections, true)
    layers.push(layer)
    const target = new THREE.WebGLRenderTarget(4, 4)
    const draw = (regions: PeopleRegions, deltaTime = FRAME_MS): ReturnType<typeof step> => {
      const view = step(regions, true, deltaTime, layer.getPeopleSource())
      layer.setPeopleView(view)
      layer.update(deltaTime)
      layer.render(target)
      return view
    }
    const select = (next: string[]): void => {
      sections.video.clips = next
      vi.mocked(window.addEventListener).mock.calls
        .filter(([type]) => type === 'videoClipsChanged')
        .forEach(([, listener]) => typeof listener === 'function' && listener(new CustomEvent('videoClipsChanged', { detail: { clips: next } })))
    }
    return { layer, draw, select, shown: () => maps.at(-1) }
  }
  const frameOf = (video?: FakeVideo): void => {
    clock += FRAME_MS
    video?.onFrame(clock, { mediaTime: clock / 1000 })
  }

  it('looks at the clip, not mirrored, holds its frame until the mask is there, and never opens the camera', async () => {
    const { draw, shown } = makeClipLayer(['dancer.mp4'])
    const [clip] = videos
    const regions = makeRegions()
    draw(regions)
    answer({ type: 'ready' })
    expect(draw(regions)).toBeNull()
    expect(regions.isStarting()).toBe(true)
    frameOf(clip)
    draw(regions)
    expect(sent().map(({ image }) => image)).toEqual([clip])
    expect(shown()?.current).toBe(clip)
    answerNewest()
    const view = draw(regions)
    expect(view?.clip).toBe(clip)
    expect([view?.picture.repeat.x, view?.picture.offset.x]).toEqual([1, 0])
    expect(shown()?.current).toBe(sent()[0])
    await flush()
    expect([getUserMedia.mock.calls.length, videos.length, regions.getState()]).toMatchObject([0, 1, { phase: 'on', usesCamera: false }])
  })

  describe('with its people found ahead of time', () => {
    /** Someone from the second second on, whose mask is the time. */
    const outlines: ClipOutlines = {
      clip: '',
      fps: 25,
      frameCount: 100,
      isEmpty: false,
      at: (seconds) => {
        const mask = { data: new Uint8Array(4).fill(seconds < 1 ? 0 : 200), width: 2, height: 2 }
        return { mask, people: seconds < 1 ? [] : [{ box: [0, 0, 1, seconds / 100], cells: mask }] }
      },
    }
    const makeSaved = (load: () => Promise<ClipOutlines> = async () => outlines): PeopleRegions => {
      const saved = new SavedOutlines((clip) => (clip === 'saved.mp4' ? '/saved' : null), load)
      const regions = new PeopleRegions({ mask: new WorkerPersonMask('https://files.test'), saved, camera: new CameraSource(), now: () => clock })
      running.push(regions)
      return regions
    }

    it('shows every frame with its own outline, with no model and nothing for Auto quality to judge', async () => {
      const { draw, shown } = makeClipLayer(['saved.mp4'])
      const [clip] = videos
      const regions = makeSaved()
      expect(draw(regions)).toBeNull()
      expect(regions.getState().phase).toBe('starting')
      await flush()
      clock = 1000
      for (let i = 0; i < 200; i++) {
        frameOf(clip)
        const view = draw(regions)
        expect(view?.arrivedAt).toBe(clock)
        expect(view?.people[0]?.box[3]).toBeCloseTo(clock / 100_000)
        expect(shown()?.current).toMatchObject({ image: clip, timestamp: clock * 1000 })
      }
      expect([workers.length, regions.getState().phase, regions.getModelRate()]).toEqual([0, 'on', null])
      regions.stop()
    })

    it('starts the model for the camera, and keeps the last outline until the first live one', async () => {
      const { draw, select } = makeClipLayer(['saved.mp4'])
      const [clip] = videos
      const regions = makeSaved()
      draw(regions)
      await flush()
      clock = 1500
      frameOf(clip)
      expect(draw(regions)?.strength).toBe(1)
      const source: PeopleSource = { kind: 'camera' }
      step(regions, true, FRAME_MS, source)
      expect(workers).toHaveLength(1)
      answer({ type: 'ready' })
      step(regions, true, FRAME_MS, source)
      await flush()
      newPicture()
      expect(step(regions, true, FRAME_MS, source)?.clip).toBe(clip)
      answerNewest()
      expect(step(regions, true, FRAME_MS, source)?.clip).toBeNull()
      select([])
    })

    it('lets a look with only saved clips show once their outlines are in', async () => {
      const regions = makeSaved()
      const hold = regions.hold('clip', ['saved.mp4'])
      const settled = vi.fn()
      void hold.ready.then(settled)
      step(regions, false)
      await flush()
      step(regions, false)
      await flush()
      expect([settled.mock.calls.length, workers.length]).toEqual([1, 0])
      hold.release()
    })

    it('goes back to the model when the outlines do not download', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      const { draw } = makeClipLayer(['saved.mp4'])
      const regions = makeSaved(async () => { throw new Error('HTTP 404') })
      draw(regions)
      await flush()
      draw(regions)
      expect(workers).toHaveLength(1)
    })

    it('holds a camera look until the model runs, whatever clip is on screen', async () => {
      const { draw } = makeClipLayer(['saved.mp4'])
      const [clip] = videos
      const regions = makeSaved()
      const hold = regions.hold('camera')
      const settled = vi.fn()
      void hold.ready.then(settled)
      draw(regions)
      await flush()
      frameOf(clip)
      draw(regions)
      await flush()
      expect([settled.mock.calls.length, getUserMedia.mock.calls.length]).toEqual([0, 0])
      answer({ type: 'ready' })
      draw(regions)
      await flush()
      newPicture()
      draw(regions)
      await flush()
      expect(settled).toHaveBeenCalledOnce()
      hold.release()
    })
  })

  it('keeps the last mask while the clip has no frame to copy', () => {
    const { draw } = makeClipLayer(['dancer.mp4'])
    const [clip] = videos
    const regions = makeRegions()
    draw(regions)
    answer({ type: 'ready' })
    frameOf(clip)
    draw(regions)
    answerNewest()
    draw(regions)
    if (clip) clip.readyState = 1
    frameOf(clip)
    for (let ms = 0; ms < 5000; ms += 100) expect(draw(regions, 100)).not.toBeNull()
    expect(sent()).toHaveLength(1)
  })

  it('moves on to the next clip halfway through the crossfade, and shows no gap between their masks', () => {
    const { layer, draw, select } = makeClipLayer(['dancer.mp4'])
    const [first] = videos
    const regions = makeRegions()
    draw(regions)
    answer({ type: 'ready' })
    frameOf(first)
    draw(regions)
    answerNewest()
    draw(regions)
    select(['earth.mp4'])
    const second = videos.at(-1)
    expect(second).not.toBe(first)
    frameOf(second)
    const seen: unknown[] = []
    for (let i = 0; i < 400; i++) {
      frameOf(first)
      // Both can get a frame at the very same time.
      second?.onFrame(clock, { mediaTime: clock / 1000 })
      const view = draw(regions)
      expect(view).not.toBeNull()
      if (seen.at(-1) !== view?.clip) seen.push(view?.clip)
      if (sent().at(-1)?.close.mock.calls.length === 0) answerNewest()
    }
    expect(seen).toEqual([first, second])
    expect(layer.getPeopleSource()).toMatchObject({ kind: 'clip', video: second })
  })

  /** Changes from one clip to another with these people in them, and says how much of each picture and outline shows on every frame. */
  const watchChange = (people: [first: number, second: number], maskDelayFrames = 4): { clip: 'first' | 'second'; outline: number; opacities: number[] }[] => {
    const { layer, draw, select, shown } = makeClipLayer(['dancer.mp4'])
    const first = videos.at(-1)
    const regions = makeRegions()
    draw(regions)
    answer({ type: 'ready' })
    frameOf(first)
    draw(regions)
    answerNewest(people[0])
    draw(regions)
    select(['other.mp4'])
    const second = videos.at(-1)
    return Array.from({ length: 120 }, (_, i) => {
      frameOf(first)
      second?.onFrame(clock, { mediaTime: clock / 1000 })
      const view = draw(regions)
      const outline = (view?.strength ?? 0) * layer.stepOutline(FRAME_MS)
      const newest = sent().at(-1)
      if (i % maskDelayFrames === 0 && newest?.close.mock.calls.length === 0) answerNewest(newest.image === second ? people[1] : people[0])
      return { clip: view?.clip === second ? 'second' : 'first', outline, opacities: shown()?.opacities ?? [] }
    })
  }

  it('fades a picture out to black with its outline, then the next one in with its own', () => {
    const frames = watchChange([255, 255])
    const old = frames.filter(({ clip }) => clip === 'first')
    const next = frames.filter(({ clip }) => clip === 'second')
    // The next picture only shows once its own mask is there, and each outline is as strong as its picture.
    old.forEach(({ outline, opacities: [bottom = 0, top] }) => {
      expect(top).toBe(0)
      expect(outline).toBeCloseTo(bottom, 1)
    })
    expect(old.at(-1)).toEqual({ clip: 'first', outline: 0, opacities: [0, 0] })
    next.forEach(({ outline, opacities: [bottom = 0, top = 0] }) => expect(outline).toBeCloseTo(bottom === 1 ? 1 : top, 1))
    expect(next[0]?.outline).toBeLessThan(0.1)
    expect(frames.at(-1)).toEqual({ clip: 'second', outline: 1, opacities: [1, 0] })
  })

  it('stays black for a slow mask, but not for one that never comes', () => {
    const longestBlack = (frames: { opacities: number[] }[]): number => frames.filter(({ opacities: [bottom, top] }) => bottom === 0 && top === 0).length * FRAME_MS
    const slow = watchChange([255, 255], 30)
    expect(longestBlack(slow)).toBeGreaterThan(200)
    expect(slow.at(-1)?.outline).toBe(1)
    const never = watchChange([255, 255], 1000)
    expect(longestBlack(never)).toBeGreaterThan(900)
    expect(longestBlack(never)).toBeLessThan(1200)
    expect(never.at(-1)).toMatchObject({ outline: 0, opacities: [1, 0] })
  })

  it('leaves no outline behind in a clip with nobody in it, and never goes black between clips without people', () => {
    const emptied = watchChange([255, 0])
    expect(emptied.filter(({ clip }) => clip === 'second').every(({ outline }) => outline === 0)).toBe(true)
    const empty = watchChange([0, 0])
    expect(empty.every(({ opacities: [bottom] }) => bottom === 1)).toBe(true)
  })

  it('never shows an older frame of the next clip than it has shown, though its held frames lag behind', () => {
    const { draw, select, shown } = makeClipLayer(['dancer.mp4'])
    const [first] = videos
    const regions = makeRegions()
    draw(regions)
    answer({ type: 'ready' })
    frameOf(first)
    draw(regions)
    answerNewest()
    draw(regions)
    select(['earth.mp4'])
    const second = videos.at(-1)
    const sentAt = new Map<unknown, number>()
    const times: number[] = []
    let version: number | undefined
    let uploadedAt = 0
    let heldFrames = 0
    for (let i = 0; i < 400; i++) {
      frameOf(first)
      second?.onFrame(clock, { mediaTime: clock / 1000 })
      const count = sent().length
      draw(regions)
      if (sent().length > count) sentAt.set(sent().at(-1), clock)
      const { current, incoming, versions } = shown() ?? {}
      const picture = incoming ?? current
      const isOwn = picture === second
      const own = versions?.[incoming ? 1 : 0]
      if (isOwn && own !== version) uploadedAt = clock
      if (isOwn) version = own
      if (isOwn) times.push(uploadedAt)
      else if (regions.getState().phase === 'on' && sentAt.has(picture) && times.length) times.push(sentAt.get(picture) ?? 0)
      if (!isOwn && sentAt.has(picture)) heldFrames++
      // A mask takes a few frames.
      if (i % 5 === 4 && sent().at(-1)?.close.mock.calls.length === 0) answerNewest()
    }
    expect(heldFrames).toBeGreaterThan(100)
    expect(times.filter((time, i) => time < (times[i - 1] ?? 0))).toEqual([])
  })

  it('plays a clip with nobody in it at its own rate, and waits for the masks only while someone is there', () => {
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    const { draw, shown } = makeClipLayer(['earth.mp4'])
    const [clip] = videos
    const regions = makeRegions()
    draw(regions)
    answer({ type: 'ready' })
    /** Two seconds of frames, each with a mask a frame later, as whether its newest own picture was on show at each. */
    const watch = (people: number): boolean[] => Array.from({ length: Math.ceil(2000 / FRAME_MS) }, () => {
      frameOf(clip)
      draw(regions)
      answerNewest(people)
      draw(regions)
      return shown()?.current === clip
    })
    expect(new Set(watch(0))).toEqual(new Set([true]))
    expect(watch(255).at(-1)).toBe(false)
    const leaving = watch(0)
    expect([leaving[0], leaving.at(-1)]).toEqual([false, true])
  })

  it('lets go of the camera at once when Video goes from the camera to a clip, and mirrors only the camera', async () => {
    const regions = await startReady()
    newPicture()
    step(regions)
    answerNewest()
    expect(step(regions)).toMatchObject({ clip: null })
    const clip = Object.assign(createFakeVideo())
    const source = { kind: 'clip', video: clip, arrivedAt: null } as unknown as PeopleSource & { arrivedAt: number | null }
    // The camera's last mask stays until the clip's first.
    expect(step(regions, true, FRAME_MS, source)).toMatchObject({ clip: null })
    expect([tracks[0]?.stop.mock.calls.length, regions.getState().usesCamera]).toEqual([1, false])
    source.arrivedAt = 5
    step(regions, true, FRAME_MS, source)
    answerNewest()
    expect(step(regions, true, FRAME_MS, source)).toMatchObject({ clip })
  })

  it('looks at the camera as soon as it shows a picture when nobody is in the clip before it', async () => {
    const { layer, draw, select } = makeClipLayer(['earth.mp4'])
    const [clip] = videos
    const regions = makeRegions()
    draw(regions)
    answer({ type: 'ready' })
    frameOf(clip)
    draw(regions)
    answerNewest(0)
    expect(draw(regions)?.strength).toBe(0)
    select([LIVE_CLIP])
    draw(regions)
    // The camera is opened for the model along with the layer, not once the clip has faded.
    expect(layer.getPeopleSource()).toMatchObject({ kind: 'clip', isCameraNext: true })
    await flush()
    expect(getUserMedia).toHaveBeenCalledOnce()
    newPicture()
    draw(regions)
    expect(layer.getPeopleSource()).toEqual({ kind: 'camera' })
  })

  it('plays the clip again when it ends while the camera is still opening', async () => {
    const { draw, select, shown } = makeClipLayer(['earth.mp4'])
    const [clip] = videos
    const regions = makeRegions()
    frameOf(clip)
    draw(regions)
    select([LIVE_CLIP])
    clip?.play.mockClear()
    clip?.addEventListener.mock.calls.filter(([type]) => type === 'ended').forEach(([, listener]) => listener())
    draw(regions)
    expect(clip?.play).toHaveBeenCalledOnce()
    expect(shown()?.current).toBe(clip)
    await flush()
  })

  it('finds nobody with Video off: nothing starts, and what ran is let go', async () => {
    const idle = makeRegions()
    expect(step(idle, true, FRAME_MS, null)).toBeNull()
    expect([workers.length, idle.getState().phase, idle.isStarting()]).toEqual([0, 'off', false])
    const regions = await startReady()
    newPicture()
    step(regions)
    answerNewest()
    expect(step(regions)).not.toBeNull()
    vi.useFakeTimers()
    expect(step(regions, true, FRAME_MS, null)).toBeNull()
    vi.advanceTimersByTime(CAMERA_KEEP_MS)
    expect(tracks[0]?.stop).toHaveBeenCalledOnce()
  })

  it('makes a hold for a clip wait for the model only', async () => {
    const regions = makeRegions()
    const settled = vi.fn()
    void regions.hold('clip').ready.then(settled)
    step(regions, false, FRAME_MS, null)
    await flush()
    expect(settled).not.toHaveBeenCalled()
    answer({ type: 'ready' })
    step(regions, false, FRAME_MS, null)
    await flush()
    expect([settled.mock.calls.length, getUserMedia.mock.calls.length]).toEqual([1, 0])
  })

  it('gets the camera ready for the next look while a clip\'s masks go on', async () => {
    const { draw } = makeClipLayer(['dancer.mp4'])
    const [clip] = videos
    const regions = makeRegions()
    draw(regions)
    answer({ type: 'ready' })
    frameOf(clip)
    draw(regions)
    answerNewest()
    draw(regions)
    const settled = vi.fn()
    void regions.hold('camera').ready.then(settled)
    draw(regions)
    await flush()
    expect(settled).not.toHaveBeenCalled()
    newPicture()
    expect(draw(regions)?.clip).toBe(clip)
    await flush()
    expect(settled).toHaveBeenCalledOnce()
  })
})

describe('PeopleRegions: trying again', () => {
  const fail = (regions: PeopleRegions, reason: string): boolean | undefined => {
    answer({ type: 'failed', reason, message: reason })
    step(regions)
    return regions.getState().canRetry
  }

  it('offers one try after a failure that may pass, so a lasting one does not hold the region', () => {
    const regions = makeRegions()
    step(regions)
    expect(fail(regions, 'download')).toBe(true)
    regions.retry()
    expect(fail(regions, 'download')).toBe(false)
  })

  it('offers none after a failure of this GPU', () => {
    const regions = makeRegions()
    step(regions)
    expect(fail(regions, 'no-webgpu')).toBe(false)
  })
})

describe('PeopleRegions: people coming and going', () => {
  it('fades the last mask out when everyone has left, and in when someone comes', async () => {
    const regions = await startReady()
    const next = (value: number, deltaTime: number): ReturnType<typeof step> => {
      newPicture()
      step(regions, true, 0)
      answerNewest(value)
      return step(regions, true, deltaTime)
    }
    const maskValue = (view: ReturnType<typeof step>): unknown => view?.mask instanceof THREE.DataTexture && view.mask.image.data?.[0]
    expect(next(200, 100)?.strength).toBe(1)
    const leaving = next(0, 100)
    expect([leaving?.strength, maskValue(leaving)]).toEqual([0.75, 200])
    expect(step(regions, true, 400)?.strength).toBe(0)
    const coming = next(220, 100)
    expect([coming?.strength, maskValue(coming)]).toEqual([0.25, 220])
  })
})

describe('PeopleRegions: a slow model', () => {
  it('counts as in use for Auto only while the regions can run', async () => {
    const regions = makeRegions()
    step(regions, false)
    expect(regions.getModelRate()).toBeNull()
    step(regions)
    expect(regions.getModelRate()).toBe('unknown')
    answer({ type: 'failed', reason: 'no-webgpu', message: 'no-webgpu' })
    step(regions)
    expect(regions.getModelRate()).toBeNull()
  })

  // At 60 frames a second: a 15 fps camera with a model just slower than it, then a slow model on a fast and a slow camera.
  it.each([[4, 5, 12], [2, 12, 5], [6, 12, 5]])('with a picture every %i frames and %i frames a mask, rates the model %i a second', async (pictureEvery, maskTakes, perSecond) => {
    const regions = await startReady()
    let answered = 0
    let sentAt: number | null = null
    for (let frame = 0; frame < 60 * 10; frame++) {
      if (frame % pictureEvery === 0) newPicture()
      if (sentAt !== null && frame - sentAt >= maskTakes) {
        answerNewest()
        answered++
        sentAt = null
      }
      step(regions, true, 1000 / 60)
      if (sentAt === null && sent().length > answered) sentAt = frame
    }
    expect(regions.getModelRate()).toBeCloseTo(perSecond)
  })

  it('takes Auto down to Saver while the regions stay on', async () => {
    const regions = await startReady()
    const quality = new QualityController()
    quality.setMaskRateProvider(regions.getModelRate)
    let isOnThroughout = true
    // A camera at 30 a second and a model that needs 200 ms.
    for (let frame = 0; frame < 60 * 40; frame++) {
      if (frame % 2 === 0) newPicture()
      if (frame % 12 === 11) answerNewest()
      const view = step(regions, true, 1000 / 60)
      if (frame > 12) isOnThroughout &&= view?.strength === 1 && regions.getState().phase === 'on'
      quality.recordFrame(1000 / 60, (frame * 1000) / 60)
    }
    expect(regions.getModelRate()).toBeCloseTo(5)
    expect([quality.getTier(), isOnThroughout]).toEqual(['saver', true])
    step(regions, false)
    expect(regions.getModelRate()).toBeNull()
  })

  describe('with a light one beside it', () => {
    const RATE = 60
    let regions: PeopleRegions
    let quality: QualityController
    let isLightPreferred = false
    let pickedTier: QualityTier | null = null
    let isOnThroughout = true
    let isEverBehind = false
    let shownAt = 0
    let at = 0

    beforeEach(async () => {
      at = 0
      isLightPreferred = false
      pickedTier = null
      isOnThroughout = true
      isEverBehind = false
      shownAt = 0
      regions = new PeopleRegions({ mask: new ModelPicker(new WorkerPersonMask('https://files.test'), createLightPersonMask()), now: () => clock, prefersLight: () => isLightPreferred, pickedTier: () => pickedTier })
      running.push(regions)
      quality = new QualityController()
      quality.setMaskRateProvider(regions.getModelRate)
      // The light one, first.
      step(regions)
      ready(0)
      step(regions)
      await flush()
    })

    const ready = (worker: number): void => workers[worker]?.onmessage({ data: { type: 'ready' } })
    /** Answers a worker's newest frame, if it has one that is not answered yet. */
    const answered = new WeakMap<FakeWorker, number>()
    const answerWorker = (worker: FakeWorker | undefined): void => {
      const frames = (worker?.postMessage.mock.calls ?? []).map(([request]) => request).filter(({ type }) => type === 'frame')
      if (!worker || frames.length <= (answered.get(worker) ?? 0)) return
      answered.set(worker, frames.length)
      worker.onmessage({ data: { type: 'mask', frame: frames.at(-1).frame, mask: { data: new Uint8Array(4).fill(255), width: 2, height: 2 }, people: [] } })
    }

    /** A camera at 30 a second, with each model's masks this many frames apart. The workers are the light model, the large one, the light one again, and the large one again. */
    const play = (seconds: number, fullTakes: number, lightTakes = 3): void => {
      for (let frame = 0; frame < RATE * seconds; frame++, at++) {
        if (frame % 2 === 0) newPicture()
        if (frame % fullTakes === fullTakes - 1) [workers[1], workers[3]].forEach(answerWorker)
        if (frame % lightTakes === lightTakes - 1) [workers[0], workers[2]].forEach(answerWorker)
        const view = step(regions, true, 1000 / RATE)
        if (at > lightTakes) isOnThroughout &&= view !== null
        isEverBehind ||= view !== null && view.arrivedAt < shownAt
        shownAt = view?.arrivedAt ?? shownAt
        quality.recordFrame(1000 / RATE, (at * 1000) / RATE)
      }
    }

    it('shows people with the light one while the large one downloads, then changes over with no gap and no step back', () => {
      play(1, 5)
      expect([regions.getState().phase, regions.isLight(), workers.length]).toEqual(['on', true, 2])
      play(20, 5)
      expect(regions.isLight()).toBe(true)
      ready(1)
      play(3, 5)
      expect([regions.isLight(), isOnThroughout, isEverBehind]).toEqual([false, true, false])
      expect(workers[0]?.terminate).toHaveBeenCalled()
    })

    it('goes back to it when the large one is too slow, and leaves the quality alone', () => {
      const tier = quality.getTier()
      play(1, 12)
      ready(1)
      play(10, 12)
      expect(workers).toHaveLength(3)
      // Still starting: the large one goes on, and Auto waits.
      play(10, 12)
      expect([regions.isLight(), regions.getModelRate()]).toEqual([false, 'unknown'])
      ready(2)
      play(10, 12)
      expect(regions.isLight()).toBe(true)
      expect(regions.getModelRate()).toBeGreaterThanOrEqual(12)
      expect(workers[1]?.terminate).toHaveBeenCalled()
      expect([quality.getTier(), isOnThroughout, isEverBehind]).toEqual([tier, true, false])
    })

    it('lowers the quality after all when the light one is slow too', () => {
      play(1, 12)
      ready(1)
      play(10, 12)
      ready(2)
      play(40, 12, 12)
      expect([regions.isLight(), quality.getTier()]).toEqual([true, 'saver'])
    })

    it('stays on the large one at 10 a second, and through a slow moment', () => {
      play(1, 6)
      ready(1)
      play(20, 6)
      play(2, 12)
      play(10, 6)
      expect([regions.isLight(), workers.length]).toEqual([false, 2])
    })

    it('tries the large one again after a while, and goes back to it once it keeps up', () => {
      play(1, 12)
      ready(1)
      play(10, 12)
      ready(2)
      play(10, 12)
      expect([regions.isLight(), workers.length]).toEqual([true, 3])
      // Whatever slowed it has gone.
      play(10, 3)
      expect([regions.isLight(), workers.length]).toEqual([true, 4])
      ready(3)
      play(3, 3)
      expect(regions.isLight()).toBe(true)
      play(5, 3)
      expect([regions.isLight(), isOnThroughout, isEverBehind]).toEqual([false, true, false])
      expect(workers[2]?.terminate).toHaveBeenCalled()
    })

    it('keeps the light one on screen through a try that is still too slow', () => {
      play(1, 12)
      ready(1)
      play(10, 12)
      ready(2)
      play(20, 12)
      expect(workers).toHaveLength(4)
      ready(3)
      play(10, 12)
      expect([regions.isLight(), isOnThroughout, isEverBehind]).toEqual([true, true, false])
      expect(workers[3]?.terminate).toHaveBeenCalled()
    })

    it('tries the large one at once when a higher quality is picked by hand', () => {
      play(1, 12)
      ready(1)
      play(10, 12)
      ready(2)
      play(5, 12)
      expect(workers).toHaveLength(3)
      pickedTier = 'balanced'
      play(1, 12)
      pickedTier = 'quality'
      play(1, 12)
      expect(workers).toHaveLength(4)
    })

    it('goes back to it on Saver, and to the large one when Saver is left', () => {
      play(1, 3)
      ready(1)
      play(5, 3)
      isLightPreferred = true
      play(1, 3)
      ready(2)
      play(5, 3)
      expect(regions.isLight()).toBe(true)
      isLightPreferred = false
      play(1, 3)
      ready(3)
      play(3, 3)
      expect([regions.isLight(), isOnThroughout, isEverBehind]).toEqual([false, true, false])
    })

    it('goes back to it on Saver, however fast the large one is', () => {
      play(1, 3)
      ready(1)
      play(5, 3)
      expect(regions.isLight()).toBe(false)
      isLightPreferred = true
      play(1, 3)
      ready(2)
      play(2, 3)
      expect([regions.isLight(), isOnThroughout]).toEqual([true, true])
    })
  })
})
