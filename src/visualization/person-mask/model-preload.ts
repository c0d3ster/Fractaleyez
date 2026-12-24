import { isMaskResponse, MaskRequest } from './messages'
import { isModelCached } from './model-cache'
import type { WorkerCode } from './worker-code'

type Progress = { loaded: number; total: number }

type NetworkInfo = { saveData?: boolean; type?: string }

declare global {
  interface Navigator {
    /** Chrome and Edge only. */
    connection?: NetworkInfo
  }
}

/** Nobody asked for the download, so it leaves alone a viewer who saves data or pays for it by the byte. */
const isMetered = ({ saveData, type }: NetworkInfo = {}): boolean => saveData === true || type === 'cellular'

/**
 * Downloads the model's files into the browser's cache before anything needs them, so the first region only has to start the model. All of
 * it (reading, checking, storing) runs in a worker of its own, so the page never waits for it. It starts neither the model nor the camera.
 * A failure is quiet: the real start downloads what is missing and reports what is wrong.
 */
export class ModelPreload {
  private running: Promise<void> | null = null
  private readonly listeners = new Set<(progress: Progress) => void>()

  constructor(private readonly code: Pick<WorkerCode, 'getUrl'>) {}

  /** Starts the download, unless one is under way. Does nothing where its files cannot be kept or data is metered. */
  start = (filesUrl: string): void => {
    if (this.running || !filesUrl || typeof caches === 'undefined' || typeof Worker === 'undefined' || isMetered(navigator.connection)) return
    if (!('gpu' in navigator)) return
    this.running = this.download(filesUrl).catch(() => undefined).finally(() => {
      this.running = null
    })
  }

  /** Resolves when a download under way has ended, reporting how far it is until then. Null when there is none to wait for. */
  join = (onProgress: (progress: Progress) => void): Promise<void> | null => {
    if (!this.running) return null
    this.listeners.add(onProgress)
    return this.running.finally(() => this.listeners.delete(onProgress))
  }

  private download = async (filesUrl: string): Promise<void> => {
    if (await isModelCached(filesUrl)) return
    const worker = new Worker(this.code.getUrl())
    await new Promise<void>((resolve) => {
      worker.onerror = (): void => resolve()
      worker.onmessage = ({ data }: MessageEvent<unknown>): void => {
        if (!isMaskResponse(data)) return
        if (data.type === 'progress') this.listeners.forEach((listener) => listener({ loaded: data.loaded, total: data.total }))
        else resolve()
      }
      const request: MaskRequest = { type: 'download', filesUrl }
      worker.postMessage(request)
    })
    worker.terminate()
  }
}
