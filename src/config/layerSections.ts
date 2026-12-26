import type { AppConfig, LayerId, LayerSectionValues } from './configDefaults'

/**
 * A live view of one layer instance's config sections: reading `sections.logo` gives the logo section as it is now. Made once, when the
 * pipeline builds the layer, and read every frame; a read allocates nothing. A layer class asks for the sections it draws from
 * (`LayerSections<'orbit' | 'particle'>`) and never reads `window.config.<type>` by name, so a second instance of a type can have its own.
 */
export type LayerSections<K extends keyof LayerSectionValues = keyof LayerSectionValues> = Readonly<Pick<LayerSectionValues, K>>

const liveConfig = (): AppConfig => window.config

/**
 * The config sections of a layer instance. An instance whose id is its type uses the config's own sections (`orbit` reads `config.orbit` and
 * `config.particle`); a further one (`orbit-2`) has its own under `config.instances`, with the type's for any it leaves out.
 */
export const layerSections = (id: LayerId, config: () => AppConfig = liveConfig): LayerSections => ({
  get video() { return config().instances?.[id]?.video ?? config().video },
  get people() { return config().instances?.[id]?.people ?? config().people },
  get fractal() { return config().instances?.[id]?.fractal ?? config().fractal },
  get orbit() { return config().instances?.[id]?.orbit ?? config().orbit },
  get particle() { return config().instances?.[id]?.particle ?? config().particle },
  get logo() { return config().instances?.[id]?.logo ?? config().logo },
})
