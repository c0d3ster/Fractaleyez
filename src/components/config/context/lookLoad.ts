/**
 * Whether the preset saved from the tour may take the screen. Not once the visitor has changed the look since they kept or saved it on
 * this page, or, on a page that did neither, since before their first press: a sign-in long after the tour must not load over a newer look.
 */
export class LookLoad {
  private from: string | null = null

  /** Call as the visitor presses something, before it takes effect. */
  note = (read: () => string): void => {
    this.from ??= read()
  }

  /** The visitor asked for this look to be kept or saved: it is what they expect to be replaced. */
  mark = (look: string): void => {
    this.from = look
  }

  allows = (look: string): boolean => this.from === null || this.from === look
}

export const lookLoad = new LookLoad()
