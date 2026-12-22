/**
 * The mask worker's own code, held in memory once `hold` was called, because the browser asks the server again for a script each time a
 * worker starts, which fails with no network. webpack bundles the file named in `new WorkerCode(new URL(...))` as a worker (webpack.config.js).
 */
export class WorkerCode {
  private heldUrl: string | null = null
  private holding: Promise<boolean> | null = null

  private readonly url: string

  constructor(url: URL) {
    this.url = url.href
  }

  /** What to start the worker from. */
  getUrl = (): string => this.heldUrl ?? this.url

  /** Fetches the code, once. Resolves to whether it is held; after a failure the next call tries again. */
  hold = (): Promise<boolean> => {
    this.holding ??= this.fetchCode().finally(() => {
      if (!this.heldUrl) this.holding = null
    })
    return this.holding
  }

  private fetchCode = async (): Promise<boolean> => {
    try {
      const response = await fetch(this.url)
      // Some servers answer a missing file with a page.
      if (!response.ok || response.headers.get('content-type')?.includes('text/html')) return false
      this.heldUrl = URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: 'text/javascript' }))
      return true
    } catch {
      return false
    }
  }
}
