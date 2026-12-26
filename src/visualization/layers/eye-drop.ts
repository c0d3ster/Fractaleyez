import { stepOpacity } from './fade'

/**
 * Takes the logo's position off the forehead when a drag picks it up there: the drag stores where the logo is drawn, so from then on it is
 * drawn where it is stored and stays under the pointer, while its size and tilt ease back as the Third eye goes out. With the Third eye on
 * again before it was out, the position eases back to the head.
 */
export class EyeDrop {
  private share = 1

  drop = (): void => {
    this.share = 0
  }

  /** Once per frame: how far the position is on the forehead, for an eye that is in by `amount`. */
  step = (deltaMs: number, isWanted: boolean, amount: number, crossfadeMs: number): number => {
    if (amount === 0) this.share = 1
    else if (isWanted) this.share = stepOpacity(this.share, 1, deltaMs, crossfadeMs)
    return amount * this.share
  }
}
