import * as THREE from 'three'

import type { LayerSections } from '../../config/layerSections'
import { clipUrl, isLiveClip, isStretchedClip } from '../../config/video.config'
import { getParticleCrossfadeDurationMs } from '../../config/visualizer.config'
import { ExposureWatch } from '../camera-exposure'
import { cameraSource } from '../camera-source'
import { loadTracker } from '../load-tracker'
import type { PeopleSource, PeopleView } from '../person-mask'
import { startupTimeline } from '../perf/startup'
import { videoStutters } from '../stutter-monitor'
import { videoFrameSignal } from '../video-frame-signal'
import { focusAt } from './clip-focus'
import { ClipTexture } from './clip-texture'
import { compileScene } from './compile-scene'
import { isNearEnd, stepOpacity } from './fade'
import { Layer } from './layer'
import { OutlineShare } from './outline-share'
import { PersonTrail, TrailFrame } from './person-trail'
import { RedrawGate } from './redraw-gate'
import { applyCrop, Crop, cropToFill, FULL_CROP, isSameCrop } from './video-crop'
import { dropShare, PlaybackCounts } from './video-drop'
import { takePrefetchedClip } from './video-prefetch'

// A longer gap between two frames of a playing clip is not counted as a stutter.
const VIDEO_GAP_MAX_MS = 2000
const VIDEO_RESUME_DELAY_MS = 250
const VIDEO_RESUME_MAX_ATTEMPTS = 5
// A clip that was handed over from is paused at once but only torn down (source released, texture freed) this long after, so that work does not land on a frame of the fade it just finished.
const RETIRE_DELAY_MS = 600
// HTMLMediaElement.HAVE_CURRENT_DATA: the incoming clip has a frame to show, so a crossfade never fades to black.
const HAVE_CURRENT_DATA = 2
// How long before the crossfade window the next clip is created, paused, so the element setup is not done in the frame the
// crossfade starts on. 0 disables preparing.
const PREPARE_LEAD_MS = 3000
// How long before the crossfade window the prepared clip's first frame is uploaded to the GPU (the heavy 4K step). At most
// PREPARE_LEAD_MS; a shorter lead spreads creating and uploading over different frames. 0 leaves the upload to the crossfade.
const WARM_LEAD_MS = 3000
// The prepared clip sits a few pixels to the side so it is not covered by the playing one (Chrome stalls a covered video).
const PREPARED_OFFSET_PX = 3
// The incoming clip is stepped no closer than this to its end, so a seek never lands past the last frame and ends it.
const STEP_END_MARGIN_MS = 50
// A clip shows its newest frames again once nobody has been found in it for this long, so a person the model loses for a moment does not make it skip.
const EMPTY_CLIP_MS = 1000
// How long a fade through black stays black for the next picture's first mask. Longer than a slow model needs, so this is for one that never answers.
const NEXT_MASK_WAIT_MS = 1000
// A decoded frame is uploaded when at least this share of the upload interval has passed on the clip's own timeline (not the
// wall clock, whose few-ms callback jitter threw away one frame in five of a 29.97fps clip held to 30). A little under 1 so a
// 30fps clip is never thinned to 15fps, while a 60fps clip still uploads every other frame.
const UPLOAD_INTERVAL_SLACK = 0.9

const isClipsDetail = (detail: unknown): detail is { clips: string[] } =>
  typeof detail === 'object' && detail !== null && 'clips' in detail && Array.isArray(detail.clips)

/** One playing clip: its <video> element, the texture sampling it, and its own resume-after-pause bookkeeping. */
type VideoSlot = {
  // Tells one slot from another that plays the same file.
  id: number
  video: HTMLVideoElement
  src: string
  texture: THREE.Texture
  // The part of the picture on the screen.
  crop: Crop
  frameHandle: number | null
  // The texture's first frame has been uploaded to the GPU ahead of use (see `warmPrepared`).
  warmed: boolean
  // Media time (ms) of the last frame uploaded, on the clip's timeline.
  lastUploadedMediaMs: number
  // When the last of its own frames to show came, or null before the first.
  shownAt: number | null
  /**
   * `held`: it shows the frame the newest mask was made from. `waiting`: it is about to, and keeps the frame it has until a mask of that one or
   * a later one is there, because masks trail the picture and it would jump back.
   */
  hold: 'none' | 'waiting' | 'held'
  // Since when nobody is found in it, or null while someone is.
  emptySince: number | null
  // When its newest frame came, or null before the first.
  arrivedAt: number | null
  // When the previous frame of this playing clip arrived (null while paused), to time the gap to the next.
  lastFrameAt: number | null
  resumeAttempts: number
  resumeTimer: ReturnType<typeof setTimeout> | undefined
  onEnded: () => void
  onPaused: () => void
  onPlaying: () => void
  // The live camera entry: lets go of the shared camera stream (null for a clip).
  releaseLive: ((options?: { lingers?: boolean }) => void) | null
  // Follows a camera that has just opened until its picture is no longer dark (null for a clip).
  exposure: ExposureWatch | null
}

type HeldPicture = Pick<PeopleView, 'picture' | 'mask' | 'clip' | 'strength' | 'arrivedAt' | 'isSaved'>

export type VideoLayerOptions = {
  /** Compiles what the compositor needs to show a trail off the layer's region (LayerCompositor.compileSpill). A trail waits for it. */
  compileSpill?: () => Promise<void>
}

/**
 * Video as a layer: a fullscreen quad textured from the current clip. The clip list comes from its video section;
 * ConfigProvider dispatches `videoClipsRestored` with the effective clips (empty when the layer is disabled). New clips
 * create the <video> element. An empty list does not tear it down at once: the compositor is still fading the layer out,
 * so the video keeps playing until the layer reports it is fully hidden (`onHidden`), then it is freed and a disabled
 * layer decodes nothing.
 *
 * When a clip is within the crossfade duration of its end, the next clip fades in over it for the same shared crossfade
 * duration, then takes over. Duration 0 keeps the plain cut. During the fade the incoming clip stays paused and is stepped
 * forward with a seek each frame (`stepIncoming`): Chrome drops the whole page to 30fps while two videos play at once, and
 * a paused one does not count. It is stepped rather than the outgoing clip because the start of a clip is right after a
 * keyframe, so each seek decodes a few frames, where near the end it decodes seconds of them.
 *
 * With someone outlined by a region, the fade goes through black instead (`isThroughBlack`): there is one mask, so the picture and its
 * outline leave together, and the next picture comes in with its own once that is there. `stepOutline` says how much of the outline to show.
 *
 * Every picture is cropped to fill the screen in its own proportions (`cropSlot`), and what is drawn from the people's mask goes by the same
 * crop (`getPeopleCrop`).
 *
 * The `realtime` entry (`LIVE_CLIP`) is the camera feed from `cameraSource` in place of a file. It has no end, so it plays
 * until it is unselected, and crossfades in and out like a clip; it cannot be seeked, so while fading in it plays.
 *
 * The people section's Trail is drawn here (PersonTrail), over the picture and behind the people in it, so it takes the layer's opacity and
 * blend mode. It only exists while a trail is set or still fading out.
 */
export class VideoLayer implements Layer {
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly geometry = new THREE.PlaneGeometry(2, 2)
  private readonly currentMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff })
  // Drawn over the current clip with its own opacity, so the result is current * (1 - t) + incoming * t.
  private readonly incomingMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
  })
  private readonly incomingQuad = new THREE.Mesh(this.geometry, this.incomingMaterial)
  private current: VideoSlot | null = null
  private incoming: VideoSlot | null = null
  // The clip after the current one, created early and held paused until the crossfade starts.
  private prepared: VideoSlot | null = null
  private incomingIndex = 0
  // Media time (ms) the paused incoming clip has been stepped to; it starts playing from here when it takes over.
  private incomingStepMs = 0
  private incomingHasFrame = false
  // People are looked for in the incoming clip from here on, until it takes over.
  private looksAtIncoming = false
  private fade = 0
  private isThroughBlack = false
  private maskWaitMs = 0
  private readonly outline = new OutlineShare()
  // How much of the outline shows (stepOutline), which the trail's people fade with.
  private outlineShare = 1
  private trail: PersonTrail | null = null
  private slotCount = 0
  private teardownWhenHidden = false
  // Faded out in full, so not on screen at all.
  private isHidden = false
  private isDisposed = false
  // Least time between texture uploads; 0 uploads every decoded frame.
  private uploadIntervalMs = 0
  // The target keeps its pixels, so a frame with no new decoded frame and no crossfade running does not redraw it.
  private readonly redrawGate = new RedrawGate()
  // The frame to show in place of the newest one, and which upload of it was drawn last (see setPeopleView).
  private peopleView: HeldPicture | null = null
  private peoplePictureVersion = 0
  private lastPlayback: { slot: VideoSlot; counts: PlaybackCounts } | null = null
  // Ends the load Auto is told about from a new current clip being created until its first frame arrives (null when none is going on).
  private endLoad: (() => void) | null = null

  /** `startsOn` says whether the layer is on as it is built; after that ConfigProvider's events say when its clips start and stop. */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly sections: Pick<LayerSections<'video' | 'people'>, 'video' | 'people'>,
    startsOn: boolean,
    private readonly options: VideoLayerOptions = {},
  ) {
    this.scene.add(new THREE.Mesh(this.geometry, this.currentMaterial))
    this.incomingQuad.visible = false
    this.incomingQuad.renderOrder = 1
    this.scene.add(this.incomingQuad)
    window.addEventListener('videoClipsRestored', this.onClipsRestored)
    window.addEventListener('videoClipsChanged', this.onClipsChanged)
    const { clips } = sections.video
    if (startsOn && clips.length) this.createVideo(clips)
  }

  /** Ready once the clip has shown its first frame (or there is no clip). */
  isReady = (): boolean => this.endLoad === null

  /** The video texture is re-uploaded at most this many times a second (null: every decoded frame). The video itself keeps decoding at its own rate. */
  setUploadFps = (fps: number | null): void => {
    this.uploadIntervalMs = fps === null ? 0 : (1000 / fps) * UPLOAD_INTERVAL_SLACK
  }

  /** The share of the current clip's frames the browser dropped since this was last called (0 with no clip); Auto reads it to tell a struggling GPU that frame times alone do not show. */
  getDropRate = (): number => {
    const slot = this.current
    if (!slot) return 0
    const { droppedVideoFrames, totalVideoFrames } = slot.video.getVideoPlaybackQuality()
    const counts = { dropped: droppedVideoFrames, total: totalVideoFrames }
    const previous = this.lastPlayback?.slot === slot ? this.lastPlayback.counts : null
    this.lastPlayback = { slot, counts }
    return dropShare(previous, counts)
  }

  /**
   * Where to look for people: the camera, the clip that is playing, or null with nothing to show. While one fades into the next, the one that
   * shows more, or the next one as soon as it has a frame when nobody is in the current one: there is no outline to keep, and a layer that
   * shows only people would stay empty for longer.
   */
  getPeopleSource = (): PeopleSource | null => {
    if (!this.incoming) this.looksAtIncoming = false
    else if (this.fade >= 0.5 || (this.incomingHasFrame && this.peopleView?.strength === 0)) this.looksAtIncoming = true
    const slot = this.looksAtIncoming ? this.incoming : this.current
    if (!slot) return null
    if (isLiveClip(slot.src)) return { kind: 'camera' }
    const isCameraNext = this.incoming !== null && isLiveClip(this.incoming.src)
    return { kind: 'clip', video: slot.video, name: slot.src, arrivedAt: slot.arrivedAt, isCameraNext }
  }

  /**
   * Shows this frame wherever the layer shows what it was taken from (the camera, or that clip) instead of the newest one, or the newest one
   * again with null. While a region is in use each frame waits for the mask made from it, so the outline fits the person (see PeopleRegions).
   * A clip with nobody in it has no outline to fit, so it plays on at its own rate. Called every frame.
   */
  setPeopleView = (view: HeldPicture | null): void => {
    const version = view?.picture.version ?? 0
    const isNewPicture = view?.picture !== this.peopleView?.picture || version !== this.peoplePictureVersion
    this.peopleView = view && { ...view }
    this.peoplePictureVersion = version
    const slots = [this.current, this.incoming].filter((slot) => slot !== null)
    slots.forEach(this.cropSlot)
    // Without its slot (just let go) the camera's is still mirrored.
    if (view) applyCrop(view.picture, this.getPeopleCrop(), view.clip === null)
    const before = slots.map(({ hold }) => hold)
    slots.forEach((slot) => { slot.hold = this.nextHold(slot, view) })
    const isChanged = slots.some(({ hold }, i) => hold !== before[i])
    if (!isChanged && !(isNewPicture && slots.some(this.isHeld))) return
    this.redrawGate.markDirty()
    // A texture that was left alone meanwhile takes the newest frame.
    slots.filter(({ hold }, i) => hold === 'none' && before[i] !== 'none').forEach((slot) => {
      slot.shownAt = slot.arrivedAt
      slot.texture.needsUpdate = true
    })
    if (this.current) this.currentMaterial.map = this.pictureOf(this.current)
    if (this.incoming) this.incomingMaterial.map = this.pictureOf(this.incoming)
  }

  /** The part of the picture the newest mask was made from that is on the screen. */
  getPeopleCrop = (): Crop => {
    const view = this.peopleView
    return (view && [this.incoming, this.current].find((slot) => slot !== null && this.isSourceOf(view, slot))?.crop) || FULL_CROP
  }

  /**
   * Crops a picture to fill the screen in its own proportions, around the person in a built-in clip as they move, and else around its middle.
   * Every frame: the clip moves on, a phone turns, and the size of a picture is only known once it has loaded.
   */
  private cropSlot = (slot: VideoSlot): void => {
    const { video, src, texture } = slot
    const focus = focusAt(src, video.currentTime) ?? undefined
    const crop = isStretchedClip(src) ? FULL_CROP : cropToFill(video.videoWidth / video.videoHeight, window.innerWidth / window.innerHeight, focus)
    if (!isSameCrop(crop, slot.crop)) this.redrawGate.markDirty()
    slot.crop = crop
    applyCrop(texture, crop, isLiveClip(src))
  }

  /**
   * How much of the people's outline to show, from 0 to 1, so it is only there as much as the picture it was made from. Called every frame,
   * after setPeopleView.
   */
  stepOutline = (deltaMs: number): number => {
    const view = this.peopleView
    if (!view) {
      this.outline.reset()
      this.outlineShare = 1
      return 1
    }
    const isMadeFrom = (slot: VideoSlot | null): boolean => slot !== null && this.isSourceOf(view, slot)
    const { current, incoming } = this.pictureOpacities()
    const pictureOpacity = isMadeFrom(this.incoming) ? incoming : isMadeFrom(this.current) ? current : 0
    this.outlineShare = this.outline.step({ pictureOpacity, hasPeople: view.strength > 0 }, deltaMs, getParticleCrossfadeDurationMs() / 2)
    return this.outlineShare
  }

  /**
   * Whether a trail is drawn, one fading out included. Until it is gone the mask stays in use, so the trail keeps behind the people. With the
   * layer faded out in full (Video at 0%) there is none to see, so it does not keep the mask.
   */
  drawsTrail = (): boolean => !this.isHidden && (this.trail?.isShowing() ?? false)

  getRegionSpill = (): THREE.Texture | null => this.trail?.getTexture() ?? null

  isSpillMasking = (): boolean => this.sections.people.trailMask.value

  isSpillCutOut = (): boolean => this.trail?.isCutOut() ?? false

  /** The people the newest mask found, for the trail: null with no mask, or one made from a picture the layer no longer plays. */
  private trailFrame = (): TrailFrame | null => {
    const view = this.peopleView
    if (!view) return null
    const slot = [this.incoming, this.current].find((candidate) => candidate !== null && this.isSourceOf(view, candidate))
    if (!slot) return null
    const { picture, mask, clip, strength, arrivedAt } = view
    return { picture, mask, isMirrored: clip === null, strength: strength * this.outlineShare, arrivedAt, source: `${slot.id}:${slot.src}`, crop: slot.crop }
  }

  /** Moves the trail's fades on, and lets it go once it is off and gone. With no clip there is nothing to draw one on. */
  private stepTrail = (deltaMs: number): void => {
    const wanted = this.current ? this.sections.people.trail.value : 'off'
    if (!this.trail && wanted === 'off') return
    this.trail ??= new PersonTrail(this.renderer, this.options.compileSpill)
    const wasShowing = this.trail.isShowing()
    const frame = this.trailFrame()
    this.trail.step(deltaMs, wanted, frame !== null && frame.strength > 0, getParticleCrossfadeDurationMs())
    // The picture without it has to be drawn once more.
    if (wasShowing !== this.trail.isShowing()) this.redrawGate.markDirty()
    if (wanted !== 'off' || this.trail.isShowing()) return
    this.trail.dispose()
    this.trail = null
  }

  /** Whether the frame of the newest mask was taken from this clip or camera. */
  private isSourceOf = ({ clip }: HeldPicture, { src, video }: VideoSlot): boolean => (clip === null ? isLiveClip(src) : clip === video)

  /** How much of each picture is on screen at this point of the fade. */
  private pictureOpacities = (): { current: number; incoming: number } => {
    if (!this.incoming) return { current: 1, incoming: 0 }
    if (!this.isThroughBlack) return { current: 1 - this.fade, incoming: this.fade }
    return { current: Math.max(0, 1 - 2 * this.fade), incoming: Math.max(0, 2 * this.fade - 1) }
  }

  /** Puts the fade on the quads. The current one is drawn opaque, so in a fade through black it is darkened. */
  private showFade = (): void => {
    this.currentMaterial.color.setScalar(this.isThroughBlack ? this.pictureOpacities().current : 1)
    this.incomingMaterial.opacity = this.pictureOpacities().incoming
  }

  private endFade = (): void => {
    this.fade = 0
    this.isThroughBlack = false
    this.maskWaitMs = 0
    this.showFade()
  }

  private nextHold = (slot: VideoSlot, view: HeldPicture | null): VideoSlot['hold'] => {
    const isLive = isLiveClip(slot.src)
    if (!view || !this.isSourceOf(view, slot)) {
      slot.emptySince = null
      return 'none'
    }
    slot.emptySince = view.strength > 0 ? null : slot.emptySince ?? performance.now()
    const isEmpty = slot.emptySince !== null && (slot.hold === 'none' || performance.now() - slot.emptySince >= EMPTY_CLIP_MS)
    if (!isLive && isEmpty) return 'none'
    return slot.hold === 'held' || slot.shownAt === null || view.arrivedAt >= slot.shownAt ? 'held' : 'waiting'
  }

  /** Whether this clip or camera shows the frame of the newest mask instead of its own newest one. */
  private isHeld = ({ hold }: VideoSlot): boolean => hold === 'held'

  private pictureOf = (slot: VideoSlot): THREE.Texture => (this.peopleView && this.isHeld(slot) ? this.peopleView.picture : slot.texture)

  /**
   * Only has something to draw while a clip is loaded (the layer gate is `video.enabled && clips.length`). A camera that has just opened is
   * dark, so the layer fades in once it is not.
   */
  isActive = (): boolean => this.current !== null && this.isBright(this.current)

  /** Whether a camera has got past its dark first pictures. A clip always has. */
  private isBright = (slot: VideoSlot): boolean => {
    if (!slot.exposure) return true
    // Without a frame it is still opening, or down: there is no picture to judge.
    if (slot.arrivedAt === null) return false
    if (!cameraSource.isSettled() && !slot.exposure.isSettled(slot.video, performance.now())) return false
    cameraSource.markSettled()
    // For good, so a camera that drops later keeps its last frame on screen.
    slot.exposure = null
    return true
  }

  /** Every clip was unselected (or the layer disabled): the compositor fades the layer out, then `onHidden` frees it. */
  isFadingOut = (): boolean => this.teardownWhenHidden

  /** Fully faded out: free the video if the clips were cleared (the layer was disabled) while it was fading. */
  onHidden = (): void => {
    this.isHidden = true
    if (!this.teardownWhenHidden) return
    this.teardownWhenHidden = false
    this.disposeVideo()
  }

  /** The programs depend on the materials having a map, not on the clip having a frame, so the compile can start once a clip exists. */
  canCompile = (): boolean => this.current !== null || this.isReady()

  /**
   * The incoming quad has no map until a crossfade starts, so for the compile it borrows the current clip's texture, and its textured
   * program is ready for the first crossfade (three walks the scene before compileAsync returns, so it is put back at once).
   */
  compile = (): Promise<void> => {
    const borrowed = this.incomingMaterial.map === null ? this.currentMaterial.map : null
    if (borrowed) this.incomingMaterial.map = borrowed
    try {
      return compileScene(this.renderer, this.scene, this.camera)
    } finally {
      if (borrowed) this.incomingMaterial.map = null
    }
  }

  /**
   * Moves the crossfade on. Not part of `render`, which is skipped at opacity 0: the mask and the camera follow what the layer plays even
   * when its picture does not show (an outline with no picture), so a change of clip has to finish there too.
   */
  update = (deltaTime: number): void => {
    this.updateCrossfade(deltaTime)
    this.stepTrail(deltaTime)
  }

  render = (target: THREE.WebGLRenderTarget): void => {
    this.isHidden = false
    const trail = this.trail?.isShowing() ? this.trail : null
    if (!this.redrawGate.shouldDraw(target, this.incoming !== null || trail !== null)) return
    this.renderer.setRenderTarget(target)
    this.renderer.setClearColor(0x000000, 1)
    this.renderer.clear()
    this.renderer.render(this.scene, this.camera)
    this.renderer.setRenderTarget(null)
    if (!trail) return
    const frame = this.trailFrame()
    const { trailLength, trailSilhouette } = this.sections.people
    if (trail.draw(frame, trailLength.value, this.outlineShare, trailSilhouette.value)) trail.drawOver(target, frame)
  }

  resize = (): void => {}

  dispose = (): void => {
    this.isDisposed = true
    window.removeEventListener('videoClipsRestored', this.onClipsRestored)
    window.removeEventListener('videoClipsChanged', this.onClipsChanged)
    this.disposeVideo()
    this.trail?.dispose()
    this.trail = null
    this.currentMaterial.dispose()
    this.incomingMaterial.dispose()
    this.geometry.dispose()
  }

  private onClipsRestored = (event: Event): void => {
    if (!(event instanceof CustomEvent) || !isClipsDetail(event.detail)) return
    const { clips } = event.detail
    if (!clips.length) {
      if (this.current) this.teardownWhenHidden = true
      return
    }
    // Re-enabled while still fading out: the clip is still playing, so just keep it.
    if (this.teardownWhenHidden && this.current) {
      this.teardownWhenHidden = false
      return
    }
    this.createVideo(clips)
  }

  /**
   * The selection changed while clips are playing. A clip that was just unselected fades out right away instead of
   * playing to its end: the crossfade to a still-selected clip starts now.
   */
  private onClipsChanged = (event: Event): void => {
    if (!(event instanceof CustomEvent) || !isClipsDetail(event.detail)) return
    const { clips } = event.detail
    const { current, incoming } = this
    if (!current || this.teardownWhenHidden || !clips.length) return
    // A pending clip that was unselected is dropped; the fade restarts below if the current one is also gone.
    if (incoming && !clips.includes(incoming.src)) this.cancelIncoming()
    if (this.prepared && !clips.includes(this.prepared.src)) this.discardPrepared()
    const currentIndex = clips.indexOf(current.src)
    if (currentIndex !== -1) {
      // Still selected: keep "next" pointing at the right neighbour in the new list.
      this.sections.video.index = currentIndex
      return
    }
    if (this.incoming) return
    const nextIndex = Math.min(this.sections.video.index, clips.length - 1)
    // startIncoming steps forward from the index, so back up one to land on nextIndex itself.
    this.sections.video.index = (nextIndex - 1 + clips.length) % clips.length
    this.startIncoming()
  }

  private cancelIncoming = (): void => {
    this.redrawGate.markDirty()
    if (this.incoming) this.disposeSlot(this.incoming)
    this.incoming = null
    this.endFade()
    this.incomingMaterial.map = null
    this.incomingMaterial.needsUpdate = true
    this.incomingQuad.visible = false
  }

  private createVideo = (clips: string[]): void => {
    this.redrawGate.markDirty()
    this.disposeVideo()
    const [first] = clips
    if (first === undefined) return
    this.sections.video.index = 0
    this.current = this.createSlot(first)
    this.endLoad = loadTracker.begin('video')
    this.currentMaterial.map = this.pictureOf(this.current)
    this.currentMaterial.needsUpdate = true
  }

  /** `autoplay` false loads the clip and leaves it paused on its first frame, offset from the playing clip, until it takes over (`promoteIncoming` plays it). */
  private createSlot = (src: string, autoplay = true): VideoSlot => {
    const live = isLiveClip(src)
    // The first clip may already be loading (video-prefetch.ts); a paused, prepared slot never takes it.
    const video = (autoplay && !live ? takePrefetchedClip(src) : null) ?? document.createElement('video')
    if (!live && !video.src) video.src = clipUrl(src)
    video.preload = 'auto'
    // Started with play() rather than the autoplay attribute: Chrome auto-pauses muted autoplay videos that
    // aren't sufficiently in view, and this one is only a 2px dot. Muted so playback is always allowed (and the clip's audio can't feed back into the mic).
    video.muted = true
    video.playsInline = true
    // Chrome only keeps decoding a video that is attached, fully opaque and not covered: a detached one
    // stalls after its first ~14 frames (so the texture froze after about a second), and one that is hidden,
    // translucent or under a canvas stalls the same way. So it lives on the page as a 2px dot in the corner,
    // above everything, and the texture below samples from it.
    Object.assign(video.style, {
      position: 'fixed',
      left: autoplay ? '0' : `${PREPARED_OFFSET_PX}px`,
      top: '0',
      width: '2px',
      height: '2px',
      zIndex: '2147483647',
      pointerEvents: 'none',
    })
    document.body.appendChild(video)
    // A live feed cannot be stepped like a paused clip, so it plays even while it is the incoming one.
    if (autoplay && !live) video.play().catch(() => undefined)

    // Our own frame callback instead of THREE.VideoTexture's (see ClipTexture): it only marks the texture dirty when the video shows a
    // new frame, at most at the tier's upload rate, so a 4K frame is uploaded at the video's frame rate, not the render rate.
    const texture = new ClipTexture(video)
    texture.minFilter = THREE.LinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.generateMipmaps = false
    texture.needsUpdate = true

    const slot: VideoSlot = {
      id: this.slotCount++,
      video,
      src,
      texture,
      crop: FULL_CROP,
      frameHandle: null,
      warmed: false,
      lastUploadedMediaMs: Number.NEGATIVE_INFINITY,
      shownAt: null,
      hold: 'none',
      emptySince: null,
      arrivedAt: null,
      lastFrameAt: null,
      resumeAttempts: 0,
      resumeTimer: undefined,
      onEnded: () => this.onEnded(slot),
      onPaused: () => this.onPaused(slot),
      onPlaying: () => {
        slot.resumeAttempts = 0
      },
      releaseLive: null,
      exposure: live ? new ExposureWatch() : null,
    }
    this.cropSlot(slot)
    if (live) {
      slot.releaseLive = cameraSource.acquire(
        (stream) => {
          video.srcObject = stream
          video.play().catch(() => undefined)
        },
        // No feed will arrive (blocked or no camera; the UI shows why): stop holding Auto in "loading" for it.
        () => {
          if (slot === this.current) this.finishLoad()
        },
      )
    }
    const onFrame = (now: DOMHighResTimeStamp, { mediaTime }: VideoFrameCallbackMetadata): void => {
      if (this.endLoad && slot === this.current) this.finishLoad()
      slot.arrivedAt = now
      // A long gap between two frames of a playing clip is a stutter the Performance panel counts; a paused clip (one held ready) has none.
      // A gap this long is a background tab or a seek, not a stutter (the display monitor ignores the same).
      if (slot.lastFrameAt !== null && now - slot.lastFrameAt < VIDEO_GAP_MAX_MS) videoStutters.record(now, now - slot.lastFrameAt)
      slot.lastFrameAt = video.paused ? null : now
      const mediaMs = mediaTime * 1000
      // A frame earlier than the last upload means the clip looped or was seeked: upload it.
      const isDue = mediaMs < slot.lastUploadedMediaMs || mediaMs - slot.lastUploadedMediaMs >= this.uploadIntervalMs
      if (isDue && slot.hold !== 'waiting') {
        slot.lastUploadedMediaMs = mediaMs
        texture.needsUpdate = true
        // While frames wait for their mask, the newest one is not what shows.
        if (!this.isHeld(slot)) {
          slot.shownAt = now
          this.redrawGate.markDirty()
          videoFrameSignal.mark()
        } else if (this.peopleView?.isSaved) {
          // Its outline is already here, so it can be drawn as soon as any other clip's frame.
          videoFrameSignal.mark()
        }
      }
      slot.frameHandle = video.requestVideoFrameCallback(onFrame)
    }
    slot.frameHandle = video.requestVideoFrameCallback(onFrame)
    video.addEventListener('ended', slot.onEnded)
    video.addEventListener('pause', slot.onPaused)
    video.addEventListener('playing', slot.onPlaying)
    return slot
  }

  private disposeSlot = (slot: VideoSlot, retireLater = false): void => {
    const { video } = slot
    if (slot.frameHandle !== null) video.cancelVideoFrameCallback(slot.frameHandle)
    slot.frameHandle = null
    video.removeEventListener('ended', slot.onEnded)
    video.removeEventListener('pause', slot.onPaused)
    video.removeEventListener('playing', slot.onPlaying)
    clearTimeout(slot.resumeTimer)
    slot.resumeTimer = undefined
    slot.resumeAttempts = 0
    video.pause()
    slot.releaseLive?.({ lingers: !this.isDisposed })
    slot.releaseLive = null
    const release = (): void => {
      video.srcObject = null
      video.removeAttribute('src')
      video.load()
      video.remove()
      slot.texture.dispose()
    }
    if (retireLater) setTimeout(release, RETIRE_DELAY_MS)
    else release()
  }

  private finishLoad = (): void => {
    if (this.endLoad) startupTimeline.mark('video-ready')
    this.endLoad?.()
    this.endLoad = null
  }

  private disposeVideo = (): void => {
    this.redrawGate.markDirty()
    this.finishLoad()
    this.discardPrepared()
    if (this.current) this.disposeSlot(this.current)
    if (this.incoming) this.disposeSlot(this.incoming)
    this.current = null
    this.incoming = null
    this.endFade()
    this.currentMaterial.map = null
    this.currentMaterial.needsUpdate = true
    this.incomingMaterial.map = null
    this.incomingMaterial.needsUpdate = true
    this.incomingQuad.visible = false
  }

  /** Starts the next clip underneath once the current one is near its end, fades it in, then hands over to it. */
  private updateCrossfade = (deltaMs: number): void => {
    const { current, incoming } = this
    if (!current) return
    const crossfadeMs = getParticleCrossfadeDurationMs()
    if (!incoming) {
      const { video } = current
      if (crossfadeMs <= 0 || video.paused) return
      if (isNearEnd(video.duration, video.currentTime, crossfadeMs)) this.startIncoming()
      else if (PREPARE_LEAD_MS > 0 && isNearEnd(video.duration, video.currentTime, crossfadeMs + PREPARE_LEAD_MS)) {
        this.prepareNext(isNearEnd(video.duration, video.currentTime, crossfadeMs + WARM_LEAD_MS))
      }
      return
    }
    // Hold at 0 until the incoming clip has a frame, so the fade never goes through black. Only until the first one: each step's
    // seek drops readyState for a moment while it decodes, and the last frame stays on screen meanwhile, so the fade carries on.
    // A camera that has just opened also gets the time to brighten, with the clip before it still on.
    if (incoming.video.readyState >= HAVE_CURRENT_DATA && this.isBright(incoming) && !this.incomingHasFrame) {
      this.incomingHasFrame = true
      this.isThroughBlack = crossfadeMs > 0 && this.peopleView !== null && this.peopleView.strength > 0
    }
    if (this.incomingHasFrame) {
      this.stepIncoming(incoming.video, deltaMs)
      const next = stepOpacity(this.fade, 1, deltaMs, crossfadeMs)
      this.fade = next > 0.5 && this.waitsForMask(incoming, deltaMs) ? 0.5 : next
    }
    this.showFade()
    if (this.fade >= 1) this.promoteIncoming()
  }

  /** Whether a fade through black has to stay black: the next picture's mask is not there yet. */
  private waitsForMask = (incoming: VideoSlot, deltaMs: number): boolean => {
    if (!this.isThroughBlack || this.fade > 0.5 || !this.peopleView || this.isSourceOf(this.peopleView, incoming)) return false
    this.maskWaitMs += deltaMs
    return this.maskWaitMs < NEXT_MASK_WAIT_MS
  }

  /** Moves the paused incoming clip forward by this frame's time; while the last seek is still decoding it skips one rather than queue behind it. */
  private stepIncoming = (video: HTMLVideoElement, deltaMs: number): void => {
    this.incomingStepMs += deltaMs
    if (video.srcObject || video.seeking) return
    const lastMs = Number.isFinite(video.duration) ? video.duration * 1000 - STEP_END_MARGIN_MS : this.incomingStepMs
    video.currentTime = Math.min(this.incomingStepMs, lastMs) / 1000
  }

  /** The clip that follows the current one in the selection, or null with nothing selected. */
  private nextClip = (): { index: number; src: string } | null => {
    const { clips } = this.sections.video
    if (!clips.length) return null
    const index = (this.sections.video.index + 1) % clips.length
    const src = clips[index]
    return src === undefined ? null : { index, src }
  }

  /** Creates the next clip paused and, once `warm`, uploads its first frame to the GPU when it has one; called each frame until the crossfade starts. */
  private prepareNext = (warm: boolean): void => {
    const next = this.nextClip()
    if (!next) return
    if (this.prepared && this.prepared.src !== next.src) this.discardPrepared()
    this.prepared ??= this.createSlot(next.src, false)
    const { prepared } = this
    if (!warm || prepared.warmed || prepared.video.readyState < HAVE_CURRENT_DATA) return
    this.renderer.initTexture(prepared.texture)
    prepared.warmed = true
  }

  private discardPrepared = (): void => {
    if (this.prepared) this.disposeSlot(this.prepared)
    this.prepared = null
  }

  /** The prepared clip when it is the one wanted next, otherwise a clip created now; either way paused on its first frame, beside the playing one. */
  private takeOrCreateSlot = (src: string): VideoSlot => {
    const { prepared } = this
    if (!prepared || prepared.src !== src) {
      this.discardPrepared()
      return this.createSlot(src, false)
    }
    this.prepared = null
    return prepared
  }

  private startIncoming = (): void => {
    this.redrawGate.markDirty()
    const next = this.nextClip()
    if (!next) return
    this.incoming = this.takeOrCreateSlot(next.src)
    this.incomingIndex = next.index
    this.incomingStepMs = 0
    this.incomingHasFrame = false
    this.looksAtIncoming = false
    this.endFade()
    this.incomingMaterial.map = this.pictureOf(this.incoming)
    this.incomingMaterial.needsUpdate = true
    this.incomingQuad.visible = true
  }

  /** The incoming clip becomes the current one and the old one is freed. */
  private promoteIncoming = (): void => {
    this.redrawGate.markDirty()
    const { current, incoming } = this
    if (!incoming) return
    if (current) this.disposeSlot(current, true)
    // It plays on from where it was stepped to, in the corner the playing clip uses.
    incoming.video.style.left = '0'
    if (incoming.video.paused) incoming.video.play().catch(() => undefined)
    this.current = incoming
    this.incoming = null
    this.endFade()
    this.sections.video.index = this.incomingIndex
    this.currentMaterial.map = this.pictureOf(this.current)
    this.currentMaterial.needsUpdate = true
    this.incomingMaterial.map = null
    this.incomingMaterial.needsUpdate = true
    this.incomingQuad.visible = false
    // A clip shorter than the crossfade ends while it fades in, when it is not yet current, so its own `ended` was ignored and none
    // follows: move on to the next clip now instead of holding its last frame.
    if (this.current.video.ended) this.onEnded(this.current)
  }

  private onEnded = (slot: VideoSlot): void => {
    // A live feed "ends" when its camera drops; cameraSource reconnects it into the same element, which holds the last frame meanwhile.
    if (slot !== this.current || slot.releaseLive) return
    const { clips } = this.sections.video
    if (!clips.length) {
      this.disposeVideo()
      return
    }
    // The camera is still opening or brightening: the clip plays again until it can take over, or the layer would be black meanwhile.
    if (this.incoming?.releaseLive && !this.incomingHasFrame && cameraSource.getState().status !== 'error') {
      slot.video.play().catch(() => undefined)
      return
    }
    // A fade through black can take longer than the clip had left: its last frame stays on while it goes on.
    if (this.incoming && this.isThroughBlack) return
    // The crossfade started but is not done (the incoming clip was slow to show a frame): finish it now.
    if (this.incoming) {
      this.fade = 1
      this.promoteIncoming()
      return
    }
    // No crossfade (duration 0, or the clip was too short to reach it): a plain cut to the next clip.
    const next = this.nextClip()
    // The camera needs its own element (a stream, not a file): hand over to it through the crossfade, which waits for its first frame.
    if (next && isLiveClip(next.src)) {
      this.startIncoming()
      return
    }
    this.discardPrepared()
    this.sections.video.index = (this.sections.video.index + 1) % clips.length
    slot.src = clips[this.sections.video.index]!
    slot.video.src = clipUrl(slot.src)
    slot.video.play().catch(() => undefined)
  }

  // Resume if the browser pauses the clip on its own (it never stops for a reason we want). Only while the page
  // is visible, after a short delay, one request at a time, and a few tries in a row (reset once it plays again),
  // so a browser that keeps pausing it can't turn this into a tight retry loop.
  private onPaused = (slot: VideoSlot): void => {
    const { video } = slot
    if (video.ended || !this.sections.video.clips.length || document.visibilityState !== 'visible') return
    if (slot.resumeTimer !== undefined || slot.resumeAttempts >= VIDEO_RESUME_MAX_ATTEMPTS) return
    slot.resumeAttempts++
    slot.resumeTimer = setTimeout(() => {
      slot.resumeTimer = undefined
      if ((this.current === slot || this.incoming === slot) && video.paused && !video.ended) video.play().catch(() => undefined)
    }, VIDEO_RESUME_DELAY_MS)
  }
}
