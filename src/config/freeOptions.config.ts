// Which options (a type or a hand-picked shape, later an element or an effect) every plan has. Shared with server/ (which compiles it on
// its own), so this file stays pure and imports nothing: the server refuses saves by it, and the client draws its locks from it.

export type OptionGroup = 'fractalType' | 'orbitType' | 'logoType' | 'fractalShape'

/** The one option of `fractalShape`, wherever on the map the shape is. */
export const MANUAL_SHAPE = 'manual'

/**
 * The free options per group, as presets store them. An option that is not here needs the group's plan feature (Lucid and up), so a new one
 * starts locked; adding it here is all it takes to free it. The split is in docs/prd/monetization.md, "Free and Lucid options".
 */
export const FREE_OPTIONS: Record<OptionGroup, readonly (number | string)[]> = {
  fractalType: [0], // index into FRACTAL_FAMILIES: Classic
  orbitType: [0], // index into ORBIT_TYPES: Hopalong (1 is Golden)
  logoType: ['single', 'zoom', 'ring'],
  fractalShape: [], // a preset on the Shape pad's path, which every plan has, stores no shape
}

type OptionFeature = 'allOptions' | 'customFractalPath'

/** The part of a plan's features (server/services/entitlements.ts) that opens options. */
export type OptionFeatures = Record<OptionFeature, boolean>

const GROUP_FEATURES: Record<OptionGroup, OptionFeature> = {
  fractalType: 'allOptions',
  orbitType: 'allOptions',
  logoType: 'allOptions',
  fractalShape: 'customFractalPath',
}

/** Whether a plan with these features has every option of the group. */
export const includesGroup = (features: OptionFeatures, group: OptionGroup): boolean => features[GROUP_FEATURES[group]]

const OPTION_NOUNS: Record<OptionGroup, string> = {
  fractalType: 'a fractal type',
  orbitType: 'an orbit type',
  logoType: 'a logo type',
  fractalShape: 'a hand-picked fractal shape',
}

type GroupSource = {
  group: OptionGroup
  /** The layer the option belongs to, which is also the config section that stores it. */
  layer: 'fractal' | 'orbit' | 'logo'
  item: string
  /** The option that any value of the item is, for one that isn't an option itself. */
  option?: string
}

const GROUP_SOURCES: readonly GroupSource[] = [
  { group: 'fractalType', layer: 'fractal', item: 'family' },
  { group: 'orbitType', layer: 'orbit', item: 'kind' },
  { group: 'logoType', layer: 'logo', item: 'type' },
  { group: 'fractalShape', layer: 'fractal', item: 'shapeRe', option: MANUAL_SHAPE },
]

/** Why a look that uses options from these groups can't be saved. The server's refusal and the client's prompt before it say the same. */
export const lockedOptionsMessage = (groups: readonly OptionGroup[]): string => {
  const layers = new Set(GROUP_SOURCES.filter(({ group }) => groups.includes(group)).map(({ layer }) => layer))
  const ways = [
    ...(groups.some((group) => group !== 'fractalShape') ? ['switch to a free one'] : []),
    ...(groups.includes('fractalShape') ? ['take the Shape pad off Manual'] : []),
    `turn ${layers.size > 1 ? 'those layers' : 'that layer'} off`,
    'or upgrade to save it',
  ].join(', ')
  return `This look uses ${groups.map((group) => OPTION_NOUNS[group]).join(' and ')} your plan doesn't include. ${ways.charAt(0).toUpperCase()}${ways.slice(1)}.`
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** `stored[key]` as a bare value; older presets stored the whole item object, so unwrap its `value`. */
const readItem = (stored: unknown, key: string): unknown => {
  const item = isRecord(stored) ? stored[key] : undefined
  return isRecord(item) && 'value' in item ? item.value : item
}

/** Whether every plan has this option. An index is rounded, the way the layers read it. */
export const isFreeOption = (group: OptionGroup, value: unknown): boolean => {
  const option = typeof value === 'number' ? Math.round(value) : value
  return FREE_OPTIONS[group].some((free) => free === option)
}

export type LockedOption = { group: OptionGroup; option: unknown }

/**
 * The options a stored preset config uses that are not free. A layer that is off uses none, and a missing value loads as the default, which
 * is always free.
 */
export const lockedOptionsIn = (config: Record<string, unknown>): LockedOption[] => {
  const meta = isRecord(config.layers) ? config.layers.meta : undefined
  return GROUP_SOURCES.flatMap(({ group, layer, item, option }) => {
    if (readItem(isRecord(meta) ? meta[layer] : undefined, 'enabled') === false) return []
    const value = readItem(config[layer], item)
    if (value === undefined || value === null || isFreeOption(group, value)) return []
    return [{ group, option: option ?? (typeof value === 'number' ? Math.round(value) : value) }]
  })
}

/** The groups those options are in. */
export const lockedGroupsIn = (config: Record<string, unknown>): OptionGroup[] => lockedOptionsIn(config).map(({ group }) => group)
