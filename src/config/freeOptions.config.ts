// Which options (a type, a hand-picked shape or a people effect, later an element) every plan has. Shared with server/ (which compiles it on
// its own), so this file stays pure and imports nothing: the server refuses saves by it, and the client draws its locks from it.

type TypeGroup = 'fractalType' | 'orbitType' | 'logoType'
/** The Video layer's people effects by the groups of its People tab, and the same outline effects around the logo. */
type EffectGroup = 'peopleTrail' | 'peopleOutline' | 'peopleFollow' | 'logoOutline'
export type OptionGroup = TypeGroup | 'fractalShape' | EffectGroup

/** The one option of `fractalShape`, wherever on the map the shape is. */
export const MANUAL_SHAPE = 'manual'

/** Shared by the people's outline effects and the logo's, so one is never free around the logo and locked around people. */
const FREE_OUTLINES = ['glow'] as const

/**
 * The free options per group, as presets store them. An option that is not here needs the group's plan feature (Lucid and up), so a new one
 * starts locked; adding it here is all it takes to free it. The split is in docs/prd/monetization.md, "Free and Lucid options".
 */
export const FREE_OPTIONS: Record<OptionGroup, readonly (number | string)[]> = {
  fractalType: [0], // index into FRACTAL_FAMILIES: Classic
  orbitType: [0], // index into ORBIT_TYPES: Hopalong (1 is Golden)
  logoType: ['single', 'zoom', 'ring'],
  fractalShape: [], // a preset on the Shape pad's path, which every plan has, stores no shape
  peopleTrail: ['off', 'color'],
  peopleOutline: FREE_OUTLINES,
  peopleFollow: ['thirdEye'],
  logoOutline: FREE_OUTLINES,
}

type OptionFeature = 'allOptions' | 'customFractalPath'

/** The part of a plan's features (server/services/entitlements.ts) that opens options. */
export type OptionFeatures = Record<OptionFeature, boolean>

const GROUP_FEATURES: Record<OptionGroup, OptionFeature> = {
  fractalType: 'allOptions',
  orbitType: 'allOptions',
  logoType: 'allOptions',
  fractalShape: 'customFractalPath',
  peopleTrail: 'allOptions',
  peopleOutline: 'allOptions',
  peopleFollow: 'allOptions',
  logoOutline: 'allOptions',
}

/** Whether a plan with these features has every option of the group. */
export const includesGroup = (features: OptionFeatures, group: OptionGroup): boolean => features[GROUP_FEATURES[group]]

type GroupSource = {
  group: OptionGroup
  layer: 'fractal' | 'orbit' | 'logo' | 'video'
  /** The config section that stores it, where that isn't the layer's own. */
  section?: 'people'
  item: string
  /** The option that any value of the item is, for one that isn't an option itself. */
  option?: string
  /** The item is a switch, and the option is the item while it is on. */
  isSwitch?: boolean
}

const OUTLINE_SWITCHES = ['contours', 'shockwave', 'glow', 'disperse'] as const
const FOLLOW_SWITCHES = ['thirdEye', 'tunnel', 'lean'] as const

const GROUP_SOURCES: readonly GroupSource[] = [
  { group: 'fractalType', layer: 'fractal', item: 'family' },
  { group: 'orbitType', layer: 'orbit', item: 'kind' },
  { group: 'logoType', layer: 'logo', item: 'type' },
  { group: 'fractalShape', layer: 'fractal', item: 'shapeRe', option: MANUAL_SHAPE },
  { group: 'peopleTrail', layer: 'video', section: 'people', item: 'trail' },
  ...OUTLINE_SWITCHES.map((item): GroupSource => ({ group: 'peopleOutline', layer: 'video', section: 'people', item, isSwitch: true })),
  ...FOLLOW_SWITCHES.map((item): GroupSource => ({ group: 'peopleFollow', layer: 'video', section: 'people', item, isSwitch: true })),
  ...OUTLINE_SWITCHES.map((item): GroupSource => ({ group: 'logoOutline', layer: 'logo', item, isSwitch: true })),
]

const OPTION_NOUNS: Record<OptionGroup, string> = {
  fractalType: 'a fractal type',
  orbitType: 'an orbit type',
  logoType: 'a logo type',
  fractalShape: 'a hand-picked fractal shape',
  peopleTrail: 'a trail effect',
  peopleOutline: 'an outline effect',
  peopleFollow: 'a follow effect',
  logoOutline: 'a logo outline effect',
}

/** For the groups whose options combine, so a look can use several. */
const PLURAL_NOUNS: Partial<Record<OptionGroup, string>> = {
  peopleOutline: 'outline effects',
  peopleFollow: 'follow effects',
  logoOutline: 'logo outline effects',
}

const EFFECT_GROUPS: readonly OptionGroup[] = ['peopleTrail', 'peopleOutline', 'peopleFollow', 'logoOutline'] satisfies EffectGroup[]
const isEffectGroup = (group: OptionGroup): boolean => EFFECT_GROUPS.includes(group)

const joinWords = (words: readonly string[]): string =>
  words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words.join('')

/**
 * Why a look that uses options from these groups (lockedGroupsIn) can't be saved. The server's refusal and the client's prompt before it say
 * the same.
 */
export const lockedOptionsMessage = (groups: readonly OptionGroup[]): string => {
  const nouns = [...new Set(groups)].map((group) => {
    const isSeveral = groups.filter((each) => each === group).length > 1
    return (isSeveral && PLURAL_NOUNS[group]) || OPTION_NOUNS[group]
  })
  const effects = groups.filter(isEffectGroup)
  // An effect has a switch of its own, so its layer needn't go.
  const others = groups.filter((group) => !isEffectGroup(group))
  const layers = new Set(GROUP_SOURCES.filter(({ group }) => others.includes(group)).map(({ layer }) => layer))
  const ways = [
    ...(others.some((group) => group !== 'fractalShape') ? ['switch to a free one'] : []),
    ...(groups.includes('fractalShape') ? ['take the Shape pad off Manual'] : []),
    ...(layers.size > 0 ? [`turn ${layers.size > 1 ? 'those layers' : 'that layer'} off`] : []),
    ...(effects.length > 0 ? [`switch the ${effects.length > 1 ? 'effects' : 'effect'} off`] : []),
    'or upgrade to save it',
  ].join(', ')
  return `This look uses ${joinWords(nouns)} your plan doesn't include. ${ways.charAt(0).toUpperCase()}${ways.slice(1)}.`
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

/** A layer is used when it is in the stack, which its stored section says (older presets only mark it as on), and not off. */
const usesLayer = (config: Record<string, unknown>, layer: GroupSource['layer']): boolean => {
  const meta = isRecord(config.layers) ? config.layers.meta : undefined
  const enabled = readItem(isRecord(meta) ? meta[layer] : undefined, 'enabled')
  return enabled !== false && (enabled === true || isRecord(config[layer]))
}

/** The option an item's stored value is, or undefined for none: nothing stored, or a switch that is off. */
const readOption = (config: Record<string, unknown>, { layer, section, item, option, isSwitch }: GroupSource): unknown => {
  const value = readItem(config[section ?? layer], item)
  if (value === undefined || value === null) return undefined
  if (isSwitch) return value ? item : undefined
  return option ?? (typeof value === 'number' ? Math.round(value) : value)
}

/**
 * The options a stored preset config uses that are not free, several of one group where they combine. A layer that is off or not in the
 * stack uses none, and a missing value loads as the default, which is always free.
 */
export const lockedOptionsIn = (config: Record<string, unknown>): LockedOption[] =>
  GROUP_SOURCES.flatMap((source) => {
    const option = usesLayer(config, source.layer) ? readOption(config, source) : undefined
    return option === undefined || isFreeOption(source.group, option) ? [] : [{ group: source.group, option }]
  })

/** The group of each of those options, so one whose options combine can be there more than once. */
export const lockedGroupsIn = (config: Record<string, unknown>): OptionGroup[] => lockedOptionsIn(config).map(({ group }) => group)
