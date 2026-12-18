import type { LayerId, LayerType } from '../../config/configDefaults'
import { DEFAULT_LAYER_ORDER, layerType } from '../../config/layers'
import type { Layer } from './layer'

/** Builds a layer of each type. A factory hands its layer the sections of that instance (layerSections), so two of one type draw their own. */
export type LayerFactories = Record<LayerType, (id: LayerId) => Layer>

// At startup the logo comes first (it is ready soonest and is what the visitor recognizes), then the fractal and the orbit, and the video
// once its clip has its first frame.
const JOIN_RANK: Record<LayerType, number> = { logo: 0, fractal: 1, orbit: 2, video: 3 }

const joinRank = (id: LayerId): number => JOIN_RANK[layerType(id)]

const drawRank = (id: LayerId): number => DEFAULT_LAYER_ORDER.indexOf(layerType(id))

/**
 * The stack plus the layers that have left it (the ones only in `previous`), back to front. A layer that left stays where it was drawn, just
 * in front of the layer that was behind it, so it fades out in place. When nothing stayed there is no such place, and the default order
 * says where it goes.
 */
export const drawOrderOf = (previous: readonly LayerId[], stack: readonly LayerId[]): LayerId[] => {
  if (stack.length === 0) return [...previous]
  const stayed = (id: LayerId): boolean => stack.includes(id)
  const firstStayed = previous.findIndex(stayed)
  if (firstStayed === -1) {
    const left = [...previous].sort((a, b) => drawRank(a) - drawRank(b))
    let placed = 0
    const order = stack.flatMap((id) => {
      const behind = left.slice(placed).filter((other) => drawRank(other) < drawRank(id))
      placed += behind.length
      return [...behind, id]
    })
    return [...order, ...left.slice(placed)]
  }
  return stack.flatMap((id) => {
    const at = previous.indexOf(id)
    if (at === -1) return [id]
    const nextStayed = previous.findIndex((other, i) => i > at && stayed(other))
    const leftInFront = previous.slice(at + 1, nextStayed === -1 ? previous.length : nextStayed)
    return [...(at === firstStayed ? previous.slice(0, at) : []), id, ...leftInFront]
  })
}

/**
 * The pipeline's layers by id, built from the stack the first time each is in it. A layer that leaves the stack fades out and stays built,
 * hidden like one that is off, so a preset or an undo that brings it back does not compile its shaders again mid-show; it costs no drawing.
 */
export class LayerSet {
  private readonly built = new Map<LayerId, Layer>()
  private stack: readonly LayerId[] | null = null
  private drawn: readonly LayerId[] = []
  private joining: readonly LayerId[] = []

  constructor(
    private readonly factories: LayerFactories,
    private readonly onBuilt: (id: LayerId, layer: Layer) => void = () => undefined,
  ) {}

  /** Every layer built so far, by id. */
  get layers(): ReadonlyMap<LayerId, Layer> { return this.built }

  /** Back to front: the stack, with the layers that left it where they were (they draw only while they fade out). */
  get drawOrder(): readonly LayerId[] { return this.drawn }

  /** The order the layers come in at startup (LayerJoin). */
  get joinOrder(): readonly LayerId[] { return this.joining }

  /** Follows the stack. Called every frame; it does something only when the order is a new one. */
  sync = (stack: readonly LayerId[]): void => {
    if (stack === this.stack) return
    this.stack = stack
    this.drawn = drawOrderOf(this.drawn, stack)
    this.joining = [...this.drawn].sort((a, b) => joinRank(a) - joinRank(b))
    this.joining.forEach(this.build)
  }

  /** Builds a layer unless it exists. Sync does it for a layer that joins the stack; the pipeline calls it ahead of time, in idle time, so a join only attaches a built layer. */
  build = (id: LayerId): void => {
    if (this.built.has(id)) return
    const layer = this.factories[layerType(id)](id)
    this.built.set(id, layer)
    this.onBuilt(id, layer)
  }

  /** The front-most layer of a class that passes `test`, for what exists once however many layers there are (the steering, the logo drag). */
  frontMost = <L extends Layer>(kind: abstract new (...args: never[]) => L, test: (id: LayerId) => boolean): L | null => {
    for (let i = this.drawn.length - 1; i >= 0; i--) {
      const id = this.drawn[i]
      if (id === undefined) continue
      const layer = this.built.get(id)
      if (layer instanceof kind && test(id)) return layer
    }
    return null
  }
}
