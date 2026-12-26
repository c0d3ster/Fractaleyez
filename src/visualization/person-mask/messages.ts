import { MASK_FAILURES, MaskFailure } from './mask-error'
import type { Mask, PersonShape } from './masks'

export type MaskRequest =
  /** Only downloads the files into the browser's cache, ahead of time (see ModelPreload). */
  | { type: 'download'; filesUrl: string }
  /** Downloads and starts the model. `filesUrl` is where the hosted files are (see peopleModel.config.ts), as a full URL. */
  | { type: 'open'; filesUrl: string }
  /** Asks for one frame's mask. Only sent once the last one was answered. */
  | { type: 'frame'; frame: VideoFrame }

export type MaskResponse =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'downloaded' }
  | { type: 'ready' }
  /** Hands the frame back with its mask, and each person in it on their own; whoever gets it closes it. */
  | { type: 'mask'; frame: VideoFrame; mask: Mask; people: PersonShape[] }
  | { type: 'failed'; reason: MaskFailure; message: string }

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

const isFrame = (value: unknown): value is VideoFrame => typeof VideoFrame !== 'undefined' && value instanceof VideoFrame

const isMask = (value: unknown): value is Mask =>
  isObject(value) && 'data' in value && value.data instanceof Uint8Array && 'width' in value && typeof value.width === 'number'
  && 'height' in value && typeof value.height === 'number'

const isShape = (value: unknown): value is PersonShape =>
  isObject(value) && 'box' in value && Array.isArray(value.box) && value.box.length === 4 && value.box.every((side) => typeof side === 'number')
  && 'cells' in value && isMask(value.cells)

const isFailure = (value: unknown): value is MaskFailure => MASK_FAILURES.some((reason) => reason === value)

export const isMaskRequest = (value: unknown): value is MaskRequest => {
  if (!isObject(value) || !('type' in value)) return false
  if (value.type === 'open' || value.type === 'download') return 'filesUrl' in value && typeof value.filesUrl === 'string'
  return value.type === 'frame' && 'frame' in value && isFrame(value.frame)
}

export const isMaskResponse = (value: unknown): value is MaskResponse => {
  if (!isObject(value) || !('type' in value)) return false
  if (value.type === 'ready' || value.type === 'downloaded') return true
  if (value.type === 'progress') return 'loaded' in value && typeof value.loaded === 'number' && 'total' in value && typeof value.total === 'number'
  if (value.type === 'mask') return 'frame' in value && isFrame(value.frame) && 'mask' in value && isMask(value.mask)
    && 'people' in value && Array.isArray(value.people) && value.people.every(isShape)
  return value.type === 'failed' && 'reason' in value && isFailure(value.reason) && 'message' in value && typeof value.message === 'string'
}
