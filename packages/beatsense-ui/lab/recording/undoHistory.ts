// A drag or a held arrow key makes many small changes: those of one kind closer together than this undo as one.
const JOIN_MS = 1000

/** The states before each change, newest last. */
export class UndoHistory<T> {
  private readonly past: T[] = []
  private last: { change: string; at: number } | null = null

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** Notes the state a change is made to. `joinAs` names a change that joins the one before it of the same name (moving one label). */
  push = (before: T, joinAs?: string): void => {
    const at = this.now()
    const joins = joinAs !== undefined && this.last?.change === joinAs && at - this.last.at < JOIN_MS
    if (!joins) this.past.push(before)
    this.last = joinAs === undefined ? null : { change: joinAs, at }
  }

  /** Takes back the last change: the state before it, or undefined with none left. */
  undo = (): T | undefined => {
    this.last = null
    return this.past.pop()
  }

  clear = (): void => {
    this.past.length = 0
    this.last = null
  }

  size = (): number => this.past.length
}
