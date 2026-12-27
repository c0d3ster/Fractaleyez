import type { AppConfig, LayerId, LayerSectionValues, UserConfigSection } from './configDefaults'

/**
 * A live view of one layer instance's config sections: reading `sections.logo` gives the logo section as it is now. Made once, when the
 * pipeline builds the layer, and read every frame; a read allocates nothing. A layer class asks for the sections it draws from
 * (`LayerSections<'orbit' | 'particle'>`) and never reads `window.config.<type>` by name, so a second instance of a type can have its own.
 */
export type LayerSections<K extends keyof LayerSectionValues = keyof LayerSectionValues> = Readonly<Pick<LayerSectionValues, K>> & {
  /** The User section (Speed, Rotation, Scale, Sway), shared by every layer. A layer reads it here, so one that is fading out keeps its own. */
  readonly user: UserConfigSection
  /** Whether the layer is fading out on settings the live config no longer has. It then leaves the heading dials alone. */
  readonly isLeaving: boolean
}

const liveConfig = (): AppConfig => window.config

/**
 * The config sections of a layer instance. An instance whose id is its type uses the config's own sections (`orbit` reads `config.orbit` and
 * `config.particle`); a further one (`orbit-2`) has its own under `config.instances`, with the type's for any it leaves out.
 */
export const layerSections = (id: LayerId, config: () => AppConfig = liveConfig): LayerSections => ({
  get user() { return config().user },
  get isLeaving() { return config() !== liveConfig() },
  get video() { return config().instances?.[id]?.video ?? config().video },
  get people() { return config().instances?.[id]?.people ?? config().people },
  get fractal() { return config().instances?.[id]?.fractal ?? config().fractal },
  get orbit() { return config().instances?.[id]?.orbit ?? config().orbit },
  get particle() { return config().instances?.[id]?.particle ?? config().particle },
  get logo() { return config().instances?.[id]?.logo ?? config().logo },
})
