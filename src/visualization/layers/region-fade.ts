import type { LayerId, LayerRegion } from '../../config/configDefaults'
import { regionWeights } from './composite.glsl'
import { stepOpacity } from './fade'

type Weights = readonly [base: number, perPerson: number]

type Fade = {
  from: Weights
  to: Weights
  /** How far it has got, from 0 to 1. */
  progress: number
}

const isSame = (a: Weights, b: Weights): boolean => a[0] === b[0] && a[1] === b[1]

const weightsOf = ({ from, to, progress }: Fade): Weights => {
  if (progress >= 1) return to
  return [from[0] + (to[0] - from[0]) * progress, from[1] + (to[1] - from[1]) * progress]
}

type RegionTarget = {
  region: LayerRegion
  hasMask: boolean
  /** The layer is fading out, so it keeps the shape it has instead of spreading over the frame on its way. */
  isLeaving?: boolean
}

/**
 * Crossfades each layer from one region to the next over the shared Crossfade Duration: when its region changes, when the first mask comes
 * in and when the mask is lost (every region then heads for Everywhere). A layer's first frame is drawn in its region at once.
 */
export class RegionFade {
  private readonly fades = new Map<LayerId, Fade>()

  /** Moves a layer on by one frame and returns the weights to draw it with (see REGION_WEIGHTS). */
  step = (key: LayerId, { region, hasMask, isLeaving = false }: RegionTarget, deltaMs: number, durationMs: number): Weights => {
    const target = regionWeights(region, hasMask)
    const current = this.fades.get(key)
    if (!current) {
      this.fades.set(key, { from: target, to: target, progress: 1 })
      return target
    }
    if (isLeaving) return weightsOf(current)
    const fade = isSame(current.to, target) ? current : { from: weightsOf(current), to: target, progress: 0 }
    const next = { ...fade, progress: stepOpacity(fade.progress, 1, deltaMs, durationMs) }
    this.fades.set(key, next)
    return weightsOf(next)
  }

  /** Whether a layer was drawn with anything but Everywhere, so the mask is still needed. */
  isShaped = (key: LayerId): boolean => {
    const fade = this.fades.get(key)
    return fade !== undefined && weightsOf(fade)[1] !== 0
  }

  /** Forgets the layers that are not drawn any more, so they start in their region when they come back. */
  keepOnly = (keys: readonly LayerId[]): void => {
    [...this.fades.keys()].filter((key) => !keys.includes(key)).forEach((key) => this.fades.delete(key))
  }
}
