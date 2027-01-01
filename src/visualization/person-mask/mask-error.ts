/** Why there is no mask. */
export const MASK_FAILURES = [
  /** The browser has no WebGPU. */
  'no-webgpu',
  /** It has, but no GPU it can use. */
  'no-adapter',
  /** The GPU cannot run the model's 16-bit shaders. */
  'no-shader-f16',
  /** The build has no `R2_PUBLIC_URL`, so there is nowhere to download from. */
  'no-address',
  /** A file could not be downloaded, or what came back was not it. */
  'download',
  /** The model did not start, or failed on a frame. */
  'model',
  /** The GPU was reset or taken away. */
  'device-lost',
  /** The worker did not start or crashed. */
  'worker',
  /** The worker stopped answering. */
  'timeout',
] as const

export type MaskFailure = typeof MASK_FAILURES[number]

// The others come from this GPU or this build, so they fail the same way every time.
const CLEARING = new Set<MaskFailure>(['download', 'model', 'device-lost', 'worker', 'timeout'])

/** Whether trying again can work. */
export const canFailureClear = (reason: MaskFailure): boolean => CLEARING.has(reason)

/** An error that knows which failure it is. */
export class MaskError extends Error {
  constructor(readonly reason: MaskFailure, message: string) {
    super(message)
    this.name = 'MaskError'
  }
}
