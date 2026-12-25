const DEVICE_STORAGE_KEY = 'cameraDeviceId'
const FACING_STORAGE_KEY = 'cameraFacing'
// Asked for, not required: the browser picks the closest mode the camera has. The quality tier caps how often frames are uploaded.
const IDEAL_WIDTH = 1920
const IDEAL_HEIGHT = 1080
const IDEAL_FPS = 60
// While the feed is wanted but down (unplugged, or held by another app), it is tried again this often, and at once when a device is plugged in.
const RECONNECT_MS = 2000
// How long the camera stays on after the Video layer moves on to a clip, so switching back shows it at once. Opening it again takes a second
// or more, and it starts out dark.
export const CAMERA_LINGER_MS = 10_000
// Errors worth retrying: the camera can come back on its own. A blocked permission or an unsupported browser cannot, so those are not retried.
const RETRYABLE_ERRORS = new Set(['NotFoundError', 'NotReadableError', 'OverconstrainedError', 'AbortError', 'CameraDisconnected'])

export type CameraStatus = 'idle' | 'starting' | 'live' | 'error'

export type CameraDevice = { deviceId: string; label: string }

/** A phone's front (selfie) or rear camera, as `getUserMedia`'s `facingMode` names them. */
export type CameraFacing = 'user' | 'environment'

/**
 * Whether to offer the front | rear choice. Before the page may use a camera the browser hides which way each one faces, so a
 * phone with more than one camera gets the choice; `facingMode` then asks the phone for the one that faces that way.
 */
export const canChooseFacing = (devices: readonly CameraDevice[]): boolean => devices.length > 1

export type CameraState = {
  status: CameraStatus
  error: string | null
  /** The feed is down with an error that is being tried again, so the status goes back and forth between 'error' and 'starting'. */
  retrying: boolean
  devices: CameraDevice[]
  /** The camera chosen in the UI (null: the browser's default). Kept per browser, not in presets: device ids are per machine. */
  deviceId: string | null
  /** The way the camera should face (the mobile Video page's Front | Rear), used when no camera is chosen by id. Kept per browser. */
  facing: CameraFacing | null
}

type StreamListener = (stream: MediaStream) => void

const readStoredDevice = (): string | null => {
  try {
    return localStorage.getItem(DEVICE_STORAGE_KEY)
  } catch {
    return null
  }
}

const readStoredFacing = (): CameraFacing | null => {
  try {
    const stored = localStorage.getItem(FACING_STORAGE_KEY)
    return stored === 'user' || stored === 'environment' ? stored : null
  } catch {
    return null
  }
}

const store = (key: string, value: string | null): void => {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Private mode or blocked storage: the choice just lasts for this page.
  }
}

const describeError = (error: unknown): string => {
  if (!(error instanceof Error)) return 'Camera unavailable'
  if (error.name === 'NotAllowedError' || error.name === 'SecurityError') return 'Camera access was blocked'
  if (error.name === 'NotFoundError' || error.name === 'OverconstrainedError') return 'No camera found'
  if (error.name === 'NotReadableError') return 'Camera is in use by another app'
  return error.message || 'Camera unavailable'
}

/**
 * The live camera feed for the video layer's `realtime` entry. One stream is shared by every slot that shows it (the
 * playing one and one fading in), counted with `acquire`/`release`, and the camera is turned off once the last one lets go.
 * Choosing another camera restarts the stream and hands the new one to every slot through its listener, and so does a
 * reconnect: when the feed drops (a cable pulled, a capture card reset) it is tried again every couple of seconds while
 * anything still shows it, and the video layer holds the last frame meanwhile.
 */
export class CameraSource {
  private stream: MediaStream | null = null
  private starting: Promise<MediaStream> | null = null
  // Bumped whenever the stream is stopped or restarted, so a request that resolves after that is thrown away.
  private generation = 0
  private readonly streamListeners = new Set<StreamListener>()
  private readonly stateListeners = new Set<() => void>()
  private state: CameraState = { status: 'idle', error: null, retrying: false, devices: [], deviceId: readStoredDevice(), facing: readStoredFacing() }
  private watchingDevices = false
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined
  private lingerTimer: ReturnType<typeof setTimeout> | undefined
  // The running stream whose picture has reached its normal brightness.
  private settledStream: MediaStream | null = null

  /** Whether the running camera has got past its dark first pictures (see ExposureWatch). A new stream starts over. */
  isSettled = (): boolean => this.stream !== null && this.settledStream === this.stream

  markSettled = (): void => {
    this.settledStream = this.stream
  }

  /**
   * Starts the camera if it is off; `onStream` gets the stream now (once it is running) and again after a device change. It returns what lets
   * go of it: the last one to do so turns the camera off, after CAMERA_LINGER_MS when it asks for that.
   */
  acquire = (onStream: StreamListener, onError: (message: string) => void): ((options?: { lingers?: boolean }) => void) => {
    clearTimeout(this.lingerTimer)
    this.streamListeners.add(onStream)
    this.watchDevices()
    this.start()
      .then((stream) => {
        if (this.streamListeners.has(onStream)) onStream(stream)
      })
      .catch((error: unknown) => {
        if (this.streamListeners.has(onStream)) onError(describeError(error))
        this.scheduleReconnect(error)
      })
    let released = false
    return ({ lingers = false } = {}) => {
      if (released) return
      released = true
      this.streamListeners.delete(onStream)
      if (this.streamListeners.size) return
      // One that is still opening, or down, is not worth keeping.
      if (lingers && this.stream) this.lingerTimer = setTimeout(this.stop, CAMERA_LINGER_MS)
      else this.stop()
    }
  }

  getState = (): CameraState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.stateListeners.add(listener)
    this.watchDevices()
    return () => {
      this.stateListeners.delete(listener)
    }
  }

  /** Switches to another camera; a running feed moves to it right away. */
  setDevice = (deviceId: string | null): void => {
    if (deviceId === this.state.deviceId) return
    store(DEVICE_STORAGE_KEY, deviceId)
    store(FACING_STORAGE_KEY, null)
    this.setState({ deviceId, facing: null })
    this.restartIfRunning()
  }

  /** Switches to the camera facing that way (a phone's front or rear), in place of one chosen by id; a running feed moves to it right away. */
  setFacing = (facing: CameraFacing): void => {
    if (facing === this.state.facing && this.state.deviceId === null) return
    store(FACING_STORAGE_KEY, facing)
    store(DEVICE_STORAGE_KEY, null)
    this.setState({ facing, deviceId: null })
    this.restartIfRunning()
  }

  private restartIfRunning = (): void => {
    if (!this.streamListeners.size) return
    this.stop()
    this.restart()
  }

  /** Tries a camera that is wanted but down now, a blocked one included, for everything that shows it. */
  retry = (): void => this.reconnectNow()

  /** Lists the cameras. Their names are only filled in once the page has been allowed to use one. */
  refreshDevices = async (): Promise<void> => {
    if (!navigator.mediaDevices?.enumerateDevices) return
    const all = await navigator.mediaDevices.enumerateDevices().catch(() => [])
    const devices = all
      .filter((device) => device.kind === 'videoinput' && device.deviceId)
      .map((device, i) => ({ deviceId: device.deviceId, label: device.label || `Camera ${i + 1}` }))
    this.setState({ devices })
  }

  /** Starts the stream again for everything that shows it, and keeps trying while it cannot. */
  private restart = (): void => {
    this.start()
      .then((stream) => this.streamListeners.forEach((listener) => listener(stream)))
      .catch((error: unknown) => this.scheduleReconnect(error))
  }

  private scheduleReconnect = (error: unknown): void => {
    if (!this.streamListeners.size || this.reconnectTimer !== undefined) return
    if (!(error instanceof Error) || !RETRYABLE_ERRORS.has(error.name)) return
    this.reconnectTimer = setTimeout(this.reconnectNow, RECONNECT_MS)
  }

  private reconnectNow = (): void => {
    clearTimeout(this.reconnectTimer)
    this.reconnectTimer = undefined
    if (!this.streamListeners.size || this.stream || this.starting) return
    this.restart()
  }

  private start = (): Promise<MediaStream> => {
    if (this.stream) return Promise.resolve(this.stream)
    if (this.starting) return this.starting
    if (!navigator.mediaDevices?.getUserMedia) {
      const error = new Error('This browser cannot use a camera here (it needs https or localhost)')
      this.setState({ status: 'error', error: error.message })
      return Promise.reject(error)
    }
    const generation = this.generation
    this.setState({ status: 'starting', error: null })
    const request = this.request(this.state.deviceId)
      .then((stream) => {
        if (generation !== this.generation) {
          stream.getTracks().forEach((track) => track.stop())
          throw new Error('Camera request was superseded')
        }
        this.stream = stream
        this.starting = null
        stream.getVideoTracks()[0]?.addEventListener('ended', () => {
          if (this.stream !== stream) return
          this.stream = null
          this.setState({ status: 'error', error: 'Camera disconnected, reconnecting…', retrying: this.streamListeners.size > 0 })
          this.scheduleReconnect(Object.assign(new Error('Camera disconnected'), { name: 'CameraDisconnected' }))
        })
        this.setState({ status: 'live', error: null, retrying: false })
        void this.refreshDevices()
        return stream
      })
      .catch((error: unknown) => {
        if (generation === this.generation) {
          this.starting = null
          const retrying = error instanceof Error && RETRYABLE_ERRORS.has(error.name) && this.streamListeners.size > 0
          this.setState({ status: 'error', error: `${describeError(error)}${retrying ? ', retrying…' : ''}`, retrying })
        }
        throw error
      })
    this.starting = request
    return request
  }

  /** The chosen camera, or the default one when that camera is gone (unplugged, or another machine's id). */
  private request = async (deviceId: string | null): Promise<MediaStream> => {
    const video = (id: string | null): MediaTrackConstraints => ({
      width: { ideal: IDEAL_WIDTH },
      height: { ideal: IDEAL_HEIGHT },
      frameRate: { ideal: IDEAL_FPS },
      ...(id ? { deviceId: { exact: id } } : this.state.facing && { facingMode: { ideal: this.state.facing } }),
    })
    try {
      return await navigator.mediaDevices.getUserMedia({ video: video(deviceId), audio: false })
    } catch (error) {
      if (!deviceId || !(error instanceof Error) || (error.name !== 'OverconstrainedError' && error.name !== 'NotFoundError')) throw error
      return navigator.mediaDevices.getUserMedia({ video: video(null), audio: false })
    }
  }

  private stop = (): void => {
    clearTimeout(this.lingerTimer)
    clearTimeout(this.reconnectTimer)
    this.reconnectTimer = undefined
    this.generation++
    this.starting = null
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
    // Nothing shows the camera any more, so an error stays on screen but is not tried again.
    this.setState(this.state.status === 'error' ? { retrying: false } : { status: 'idle', error: null, retrying: false })
  }

  private watchDevices = (): void => {
    if (this.watchingDevices || !navigator.mediaDevices) return
    this.watchingDevices = true
    navigator.mediaDevices.addEventListener?.('devicechange', () => {
      void this.refreshDevices()
      // A camera was plugged in: a feed that is down tries it now instead of waiting for the next retry.
      if (this.reconnectTimer !== undefined) this.reconnectNow()
    })
    void this.refreshDevices()
  }

  private setState = (patch: Partial<CameraState>): void => {
    this.state = { ...this.state, ...patch }
    this.stateListeners.forEach((listener) => listener())
  }
}

export const cameraSource = new CameraSource()
