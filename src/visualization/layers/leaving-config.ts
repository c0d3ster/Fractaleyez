import type { AppConfig, LayerId } from '../../config/configDefaults'
import { isLayerOn } from '../../config/layerStack'

/**
 * The config each layer draws from. A preset that leaves a layer out resets that layer's sections to their defaults on the frame it loads,
 * while the layer is still at full opacity, so a layer that is off but still on screen keeps the config it was last on with until it has
 * faded out. Asked on every read, not once per frame: the orbit's own timer can read between a preset load and the next frame.
 */
export class LeavingConfig {
  private readonly lastOn = new Map<LayerId, AppConfig>()

  constructor(
    private readonly isShowing: (id: LayerId) => boolean,
    private readonly live: () => AppConfig = () => window.config,
  ) {}

  /** Remembers the config of every layer that is on. Called once per frame. */
  record = (ids: readonly LayerId[]): void => {
    const config = this.live()
    ids.forEach((id) => {
      if (isLayerOn(config.layers, id)) this.lastOn.set(id, config)
    })
  }

  configFor = (id: LayerId): AppConfig => {
    const config = this.live()
    if (isLayerOn(config.layers, id) || !this.isShowing(id)) return config
    return this.lastOn.get(id) ?? config
  }
}
