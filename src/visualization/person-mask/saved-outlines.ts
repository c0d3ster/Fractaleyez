import type * as THREE from 'three'

import { putMask } from './mask-texture'
import { ClipOutlines, unpackOutlines } from './outline-file'
import type { MaskedFrame } from './person-mask-source'

export type SavedState = 'none' | 'loading' | 'ready' | 'failed'

const MICROSECONDS = 1e6

const download = async (url: string): Promise<ClipOutlines> => {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return unpackOutlines(new Uint8Array(await response.arrayBuffer()))
}

const copyFrame = (video: HTMLVideoElement): VideoFrame | null => {
  try {
    return new VideoFrame(video)
  } catch {
    return null
  }
}

/**
 * Plays the people found in the built-in clips ahead of time (outline-file.ts), in place of the model: every frame has its outline at once, on
 * any machine. `urlOf` gives the address of a clip's file, or null for a clip that has none.
 */
export class SavedOutlines {
  private readonly loads = new Map<string, { state: SavedState; outlines: ClipOutlines | null }>()
  private latest: MaskedFrame<VideoFrame> | null = null
  private texture: THREE.DataTexture | null = null

  constructor(private readonly urlOf: (clip: string) => string | null, private readonly load: (url: string) => Promise<ClipOutlines> = download) {}

  /** Downloads a clip's outlines, unless that is done, under way or has failed. */
  prepare = (clip: string): void => {
    const url = this.urlOf(clip)
    if (url === null || this.loads.has(clip)) return
    this.loads.set(clip, { state: 'loading', outlines: null })
    this.load(url).then((outlines) => {
      this.loads.set(clip, { state: 'ready', outlines })
    }).catch((error: unknown) => {
      console.warn(`The people in ${clip} are found live: ${error instanceof Error ? error.message : String(error)}`)
      this.loads.set(clip, { state: 'failed', outlines: null })
    })
  }

  /** 'none' for a clip that has no outlines, or whose download was not asked for. */
  getState = (clip: string): SavedState => this.loads.get(clip)?.state ?? 'none'

  has = (clip: string): boolean => this.urlOf(clip) !== null && this.getState(clip) !== 'failed'

  /** Takes the frame the clip shows now, with its outline. `arrivedAt` tells one frame from the next. */
  update = (clip: string, video: HTMLVideoElement, arrivedAt: number): void => {
    const outlines = this.loads.get(clip)?.outlines
    if (!outlines) return
    const { latest } = this
    // With nobody in the whole clip one frame says it all, so the others are not copied.
    if (latest?.takenFrom === video && (latest.arrivedAt === arrivedAt || outlines.isEmpty)) return
    const frame = copyFrame(video)
    if (!frame) return
    const { mask, people } = outlines.at(frame.timestamp / MICROSECONDS)
    const hasPeople = people.length > 0
    // With nobody there the last person stays in the texture, for their fade out.
    const kept = !hasPeople && this.texture && latest?.takenFrom === video ? { mask: this.texture, cells: latest.cells } : null
    this.clear()
    this.texture = kept?.mask ?? putMask(this.texture, mask)
    this.latest = { frame, takenFrom: video, mask: this.texture, cells: kept?.cells ?? mask, people, hasPeople, arrivedAt }
  }

  getLatest = (): MaskedFrame<VideoFrame> | null => this.latest

  /** Lets go of the frame on show. */
  clear = (): void => {
    this.latest?.frame.close()
    this.latest = null
  }

  /** `clear`, and a download that failed may be tried again. */
  stop = (): void => {
    this.clear()
    this.loads.forEach(({ state }, clip) => {
      if (state === 'failed') this.loads.delete(clip)
    })
  }
}
