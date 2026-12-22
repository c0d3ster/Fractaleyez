/** One reading of the page, taken every few seconds. */
export type LongRunReading = {
  /** Masks made since the reading before. */
  masks: number
  /** JS heap in use, or null where the browser does not say (only Chromium does). */
  heapBytes: number | null
  /** The probe's gauges: three.js geometry, texture and program counts among them. */
  gauges: Record<string, number>
}

export type LongRunRow = {
  /** Minutes since the log started, at the end of this row's minute. */
  minute: number
  masksPerSecond: number
  /** The lowest of the minute, which is closest to what is really held: the figure climbs until the browser cleans up. */
  heapMb: number | null
  gauges: Record<string, number>
}

export type LongRunReport = {
  rows: LongRunRow[]
  /** Heap at the last minute against minute 10, as a share: 0.1 is 10% more. Null until there are 20 minutes, or with no heap figure. */
  heapChange: number | null
  /** Mask rate of the last 10 minutes against the first 10, as a share. Null until there are 20 minutes, or with no masks in the first 10. */
  maskRateChange: number | null
}

const MINUTE_MS = 60_000
const COMPARED_MINUTES = 10
// A day.
const MAX_ROWS = 1440

const round = (value: number, places: number): number => Number(value.toFixed(places))
const changeOf = (first: number | null | undefined, last: number | null | undefined): number | null =>
  first && typeof last === 'number' ? round(last / first - 1, 3) : null
const meanRate = (rows: readonly LongRunRow[]): number => rows.reduce((sum, { masksPerSecond }) => sum + masksPerSecond, 0) / rows.length

/** A row a minute of what a run of hours should keep steady. It stops at a day, so the log itself does not grow without end. */
export class LongRunLog {
  private rows: LongRunRow[] = []
  private minuteStartedAt: number
  private startedAt: number
  private masks = 0
  private lowestHeap: number | null = null

  constructor(now: number) {
    this.startedAt = now
    this.minuteStartedAt = now
  }

  add = (now: number, { masks, heapBytes, gauges }: LongRunReading): void => {
    this.masks += masks
    if (heapBytes !== null) this.lowestHeap = Math.min(heapBytes, this.lowestHeap ?? heapBytes)
    const elapsed = now - this.minuteStartedAt
    if (elapsed < MINUTE_MS) return
    if (this.rows.length < MAX_ROWS) {
      this.rows.push({
        minute: Math.round((now - this.startedAt) / MINUTE_MS),
        masksPerSecond: round(this.masks / (elapsed / 1000), 1),
        heapMb: this.lowestHeap === null ? null : round(this.lowestHeap / 1e6, 1),
        gauges,
      })
    }
    this.minuteStartedAt = now
    this.masks = 0
    this.lowestHeap = null
  }

  report = (): LongRunReport => {
    const { rows } = this
    const isLongEnough = rows.length >= 2 * COMPARED_MINUTES
    return {
      rows: [...rows],
      heapChange: isLongEnough ? changeOf(rows[COMPARED_MINUTES - 1]?.heapMb, rows.at(-1)?.heapMb) : null,
      maskRateChange: isLongEnough ? changeOf(meanRate(rows.slice(0, COMPARED_MINUTES)), meanRate(rows.slice(-COMPARED_MINUTES))) : null,
    }
  }
}
