const PROGRESS_MS = 100

type Report = (loaded: number, total: number) => void

/** Reports at most every PROGRESS_MS, and always the end. */
export const throttled = (onProgress: Report): Report => {
  let reportedAt = -PROGRESS_MS
  return (loaded, total) => {
    const now = performance.now()
    if (loaded < total && now - reportedAt < PROGRESS_MS) return
    reportedAt = now
    onProgress(loaded, total)
  }
}
