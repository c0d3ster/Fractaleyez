import { CameraSource, cameraSource } from '../camera-source'

/** The camera's picture as it is now. The same `arrivedAt` means it is still the same picture. */
export type CameraPicture = { image: HTMLVideoElement; arrivedAt: number }

// The video layer's own elements sit at 0 and 3 (see createSlot in video-layer.ts), and Chrome stalls a covered video.
const OFFSET_PX = 6
// A camera that counts as live but has shown nothing new for this long has no picture, so nobody waits for its next one.
const STALLED_MS = 2000
// Time is counted per drawn frame, at most this much each, so a hidden tab is not taken for a stalled camera.
const MAX_STEP_MS = 100

/**
 * Takes the shared camera's pictures for the person mask, whether or not the Video layer shows the camera. It has a <video> of its own and
 * holds the camera only from `start` to `stop`.
 */
export class CameraCapture {
  private video: HTMLVideoElement | null = null
  private letGo: (() => void) | null = null
  private frameHandle = 0
  private arrivedAt: number | null = null
  private readAt: number | null = null
  private silentMs = 0

  constructor(private readonly camera: Pick<CameraSource, 'acquire' | 'getState'> = cameraSource) {}

  /** Opens the camera, or joins whoever has it open already, which asks for no second permission. */
  start = (): void => {
    if (this.video) return
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    // Never visible: with the Video layer's own, it would be the second video playing on screen, and Chrome then draws the whole page at half
    // the screen's rate. Unlike a clip, which stalls when it is hidden (createSlot in video-layer.ts), a camera keeps giving new pictures.
    Object.assign(video.style, { position: 'fixed', left: `${OFFSET_PX}px`, top: '0', width: '2px', height: '2px', zIndex: '2147483647', pointerEvents: 'none', opacity: '0' })
    document.body.appendChild(video)
    this.video = video
    const onFrame = (now: DOMHighResTimeStamp): void => {
      this.arrivedAt = now
      this.frameHandle = video.requestVideoFrameCallback(onFrame)
    }
    this.frameHandle = video.requestVideoFrameCallback(onFrame)
    this.letGo = this.camera.acquire((stream) => {
      // Another camera, or the same one plugged back in: the old one's last picture is not this one's.
      this.arrivedAt = null
      video.srcObject = stream
      this.play()
    }, () => undefined)
  }

  stop = (): void => {
    const { video } = this
    if (!video) return
    video.cancelVideoFrameCallback(this.frameHandle)
    this.letGo?.()
    this.letGo = null
    this.video = null
    this.arrivedAt = null
    this.readAt = null
    this.silentMs = 0
    video.pause()
    video.srcObject = null
    video.remove()
  }

  isOpen = (): boolean => this.video !== null

  /** The newest picture, or null while the camera is off, starting, unplugged or stalled. Called once per drawn frame. */
  read = (deltaTime: number): CameraPicture | null => {
    const { video } = this
    if (!video || this.camera.getState().status !== 'live') {
      // What a dropped camera showed last does not come back with the next one.
      this.arrivedAt = null
      this.silentMs = 0
      return null
    }
    const { arrivedAt } = this
    const silentBefore = this.silentMs
    this.silentMs = arrivedAt === this.readAt ? silentBefore + Math.min(deltaTime, MAX_STEP_MS) : 0
    this.readAt = arrivedAt
    if (this.silentMs <= STALLED_MS) return arrivedAt === null ? null : { image: video, arrivedAt }
    // A play() the browser refuses is asked again, once for each further stretch of silence.
    if (Math.ceil(this.silentMs / STALLED_MS) > Math.ceil(silentBefore / STALLED_MS)) this.play()
    return null
  }

  private play = (): void => {
    this.video?.play().catch(() => undefined)
  }
}
