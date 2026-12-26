import { stepOpacity } from './fade'

type OutlineStep = {
  /** How much of the picture the mask was made from is on screen, from 0 to 1; 0 when that picture is gone. */
  pictureOpacity: number
  /** Whether the mask has anyone in it. With nobody there is no outline on screen, so nothing can jump. */
  hasPeople: boolean
}

/**
 * How much of the people's outline to show while the Video layer changes what it plays, so an outline comes and goes with its own picture. It
 * follows that picture's opacity. A mask that comes late, with its picture already there, fades in instead of appearing at once.
 */
export class OutlineShare {
  private share = 1
  private hadPeople = false

  step = ({ pictureOpacity, hasPeople }: OutlineStep, deltaMs: number, fadeMs: number): number => {
    this.share = this.hadPeople ? stepOpacity(this.share, pictureOpacity, deltaMs, fadeMs) : pictureOpacity
    this.hadPeople = hasPeople
    return this.share
  }

  /** No mask is on show. */
  reset = (): void => {
    this.hadPeople = false
  }
}
