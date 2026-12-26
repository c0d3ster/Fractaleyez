import { FakePersonMask } from './fake-person-mask'
import type { CameraFrame, MaskedFrame } from './person-mask-source'
import { captureFrame, PeopleMaskModel, PersonMaskState } from './worker-person-mask'

/**
 * The fake mask in the model's place, for a machine or a script with no model to run (`?fakeMask=1`, see people-regions.ts): the regions and
 * the people effects then work on whatever the Video layer shows, a clip or Chrome's fake camera, with one outline walking across it.
 * Nothing is downloaded. `loadMs` makes it pretend to download for that long first, so what shows meanwhile can be looked at.
 */
export class FakeMaskModel implements PeopleMaskModel {
  private readonly source = new FakePersonMask()
  private state: PersonMaskState = { status: 'idle' }
  private loadedMs = 0
  private waitedMs = 0
  private sentArrival: number | null = null
  private latest: MaskedFrame<VideoFrame> | null = null

  constructor(private readonly loadMs = 0) {}

  start = (): void => {
    if (this.state.status !== 'idle') return
    this.loadedMs = 0
    this.state = this.loadMs > 0 ? { status: 'loading', loaded: 0, total: this.loadMs } : { status: 'ready' }
  }

  stop = (): void => {
    this.drop()
    this.sentArrival = null
    this.state = { status: 'idle' }
  }

  getState = (): PersonMaskState => this.state

  preload = (): void => undefined

  prepareOffline = async (): Promise<boolean> => true

  idle = (deltaTime: number): void => this.load(deltaTime)

  update = (frame: CameraFrame | null, deltaTime: number, arrivedAt = performance.now()): void => {
    this.load(deltaTime)
    this.waitedMs += deltaTime
    if (!frame) return this.drop()
    if (this.state.status !== 'ready' || arrivedAt === this.sentArrival) return
    const copy = captureFrame(frame)
    if (!copy) return
    this.sentArrival = arrivedAt
    // The walk goes on by the time since the last mask, so it keeps its pace whatever the picture's frame rate.
    this.source.update(frame, this.waitedMs, arrivedAt)
    this.waitedMs = 0
    const made = this.source.getLatest()
    this.drop()
    if (made) this.latest = { ...made, frame: copy }
    else copy.close()
  }

  getLatest = (): MaskedFrame<VideoFrame> | null => this.latest

  private load = (deltaTime: number): void => {
    if (this.state.status !== 'loading') return
    this.loadedMs += deltaTime
    this.state = this.loadedMs < this.loadMs ? { status: 'loading', loaded: this.loadedMs, total: this.loadMs } : { status: 'ready' }
  }

  private drop = (): void => {
    this.latest?.frame.close()
    this.latest = null
  }
}
