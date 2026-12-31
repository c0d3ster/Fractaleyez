import type { FlushResult } from '../config/context/flushPendingPreset'

/**
 * Whether Save tries the kept look again instead of keeping the live one. A try that failed, or found its name taken, may have saved with
 * the answer lost. The server knows that look when it is sent again, but not the live one, whose camera has moved on.
 */
export const isRetry = (result: FlushResult | null): boolean => result?.status === 'failed' || result?.status === 'nameTaken'

/** Runs one at a time: what is asked for while one runs is dropped. */
export const oneAtATime = (onBusy: (busy: boolean) => void): ((run: () => Promise<void>) => Promise<void>) => {
  let isBusy = false
  return async (run) => {
    if (isBusy) return
    isBusy = true
    onBusy(true)
    try {
      await run()
    } finally {
      isBusy = false
      onBusy(false)
    }
  }
}
