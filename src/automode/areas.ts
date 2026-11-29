import { AUTO_AREAS, type AppConfig, type AutoArea, type AutoConfigSection } from '../config/configDefaults'

/** The root Auto switch: on when every area is, off when none is, mixed in between. It is read from the areas, never stored. */
export type AutoRootState = 'on' | 'off' | 'mixed'

export const autoRootState = (auto: AutoConfigSection): AutoRootState => {
  const on = AUTO_AREAS.filter((area) => auto[area].value).length
  if (on === AUTO_AREAS.length) return 'on'
  if (on === 0) return 'off'
  return 'mixed'
}

/** Each area's switch as a plain map, for autoMode.setAreas. */
export const autoAreaValues = (auto: AutoConfigSection): Record<AutoArea, boolean> =>
  Object.fromEntries(AUTO_AREAS.map((area) => [area, auto[area].value])) as Record<AutoArea, boolean>

/** The config with one area switched; the same object when it already was. */
export const withAutoArea = (config: AppConfig, area: AutoArea, on: boolean): AppConfig =>
  config.auto[area].value === on ? config : { ...config, auto: { ...config.auto, [area]: { ...config.auto[area], value: on } } }

/** The root switch's click: every area on, or every area off. */
export const withAllAutoAreas = (config: AppConfig, on: boolean): AppConfig =>
  AUTO_AREAS.reduce((next, area) => withAutoArea(next, area, on), config)
