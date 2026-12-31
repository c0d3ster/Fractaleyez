import { audioConfig } from './audio.config'
import { userConfig } from './user.config'
import { visualizerConfig } from './visualizer.config'
import { orbitConfig } from './orbit.config'
import { particleConfig } from './particle.config'
import { colorConfig } from './color.config'
import { videoConfig } from './video.config'
import { fractalConfig } from './fractal.config'
import { BLOOM_SHAPES } from '../visualization/layers/logo-bloom'
import { logoConfig } from './logo.config'
import { layerConfig } from './layers.config'
import { peopleConfig } from './people.config'

export type SliderItem = {
  name: string
  /** What the control does, shown in the info strip while it is hovered. It is not stored in presets. */
  description?: string
  type: 'slider'
  defaultValue: number
  value: number
  min: number
  max: number
  step: number
}

export type CheckboxItem = {
  name: string
  description?: string
  type: 'checkbox'
  defaultValue: boolean
  value: boolean
}

export type MultiselectItem = {
  name: string
  description?: string
  type: 'multiselect'
  defaultValue: string[]
  value: string[]
  min: number
  max: number
}

/** One of a fixed list of named options, drawn by its own picker (the logo Type: LogoTypePicker). `labels` name the options, in `options` order. */
export type SelectItem<T extends string = string> = {
  name: string
  description?: string
  type: 'select'
  defaultValue: T
  value: T
  options: readonly T[]
  labels: readonly string[]
  /** Per option, what it does, shown in the info strip while it is hovered. */
  optionDescriptions?: readonly string[]
}

export type ConfigItem = SliderItem | CheckboxItem | MultiselectItem | SelectItem

export type UserConfigSection = {
  speed: SliderItem
  rotationSpeed: SliderItem
  scaleFactor: SliderItem
  sway: SliderItem
  reverseLean: CheckboxItem // Orbit and the logo go against the fractal's direction (the fractal always steers toward the camera pad)
}

export type FractalConfigSection = {
  tour: SliderItem
  family: SliderItem // index into FRACTAL_FAMILIES; picked on the Type row above the Shape pad, not a slider
  lockLayout: CheckboxItem
}

export type AudioConfigSection = {
  soundThreshold: SliderItem
  ignoreTime: SliderItem
}

export type EffectsConfigSection = {
  cyclone: CheckboxItem
  wobWob: CheckboxItem
  switcheroo: CheckboxItem
  colorShift: CheckboxItem
  glow: CheckboxItem
  shockwave: CheckboxItem
  rgbShift: CheckboxItem
  kaleidoscope: CheckboxItem
  kaleidoscopeSource: SliderItem // 0 to 1 across the screen: where the slice every strip of the straight mirrors shows is taken from; picked by clicking the dial, not a slider
  kaleidoscopeMode: SliderItem // 0 radial, 1 horizontal mirror, 2 vertical mirror; picked with the three buttons above the kaleidoscope chip, not a slider
  kaleidoscopeCount: SliderItem // wedges around the screen center when kaleidoscope is on; shown as its tile's stepper, not a slider
}

export type OrbitConfigSection = {
  kind: SliderItem // index into ORBIT_TYPES; picked on the orbit Type row above the knobs, not a slider
  a: SliderItem
  b: SliderItem
  c: SliderItem
  d: SliderItem
  e: SliderItem
}

export type ColorConfigSection = {
  saturation: SliderItem
  rangeStart: SliderItem // the range handles on the palette strip, 0..1; an end before the start wraps through the seam
  rangeEnd: SliderItem
  palette: MultiselectItem // single-select via min:1,max:1; 'custom' or a named palette id (the default is 'rainbow')
  customStops: MultiselectItem // hex colors of the custom palette
  paletteCycles: SliderItem
  palettePhase: SliderItem
  paletteReverse: CheckboxItem
  paletteHardEdge: CheckboxItem // keeps the seam where a palette wraps instead of playing it out and back
}

export type ParticleConfigSection = {
  particleSize: SliderItem
  particlesPerLayer: SliderItem
  layers: SliderItem
  levels: SliderItem
  sprites: MultiselectItem
}

export type VideoConfigSection = {
  clips: string[]
  allClips: string[]
  index: number
}

/** Stored/authored shape of a preset's video config — allClips is the runtime clip catalog, computed by mergeVideo and never persisted. */
export type StoredVideoSection = Pick<VideoConfigSection, 'clips'> & Partial<Pick<VideoConfigSection, 'index'>>

export type PeopleTrail = typeof peopleConfig.trail_OPTIONS[number]
export type ContoursDirection = typeof peopleConfig.contoursDirection_OPTIONS[number]

/** The effects that react to the people in the Video layer's picture (docs/prd/people-effects.md). They belong to the Video layer. */
export type PeopleConfigSection = {
  trail: SelectItem<PeopleTrail> // picked with the Trail chips on the People tab
  trailLength: SliderItem // seconds
  trailSilhouette: CheckboxItem // the trail is the person's flat shape, not their picture
  trailMask: CheckboxItem // the trail counts as the person for the other layers' regions
  // The outline effects, drawn over the finished stack from the distance to the people's outline. Chips on the People tab, which combine.
  contours: CheckboxItem
  contoursDirection: SelectItem<ContoursDirection> // the Out / In switch
  shockwave: CheckboxItem
  glow: CheckboxItem
  disperse: CheckboxItem
  reach: SliderItem // hundredths of the screen's height
  // The Follow effects, which follow the head of the largest person in the picture. Chips on the People tab, which combine.
  thirdEye: CheckboxItem // the logo sits on the forehead, sized to the head and tilted with it
  tunnel: CheckboxItem // the far end of the Orbit tunnel and the fractal's center stay behind the head
  lean: CheckboxItem // Orbit and the fractal tilt with the body
}

export type LayerType = 'video' | 'fractal' | 'orbit' | 'logo' // widened as layer types are added

/**
 * One layer in the stack. A type's first (for now only) layer has its type as its id, the key stored presets and shared links use; a later
 * one would be `<type>-2`. Ask `layerType(id)` for the type rather than treating the id as one.
 */
export type LayerId = LayerType | `${LayerType}-${number}`

/** Every blend mode, in the order the layer header's picker shows them. Each layer's default is set in createLayerMeta. */
export const BLEND_MODES = ['mask', 'over', 'screen', 'difference'] as const
export type BlendMode = typeof BLEND_MODES[number]

/** Where a layer shows: the whole frame, only on the people the camera sees, or everywhere but on them. */
export const LAYER_REGIONS = ['everywhere', 'people', 'background'] as const
export type LayerRegion = typeof LAYER_REGIONS[number]

export type LayerMeta = {
  enabled: CheckboxItem
  opacity: SliderItem
  blendMode: BlendMode // not a ConfigItem: a bare value, stored only when it differs from the layer's default
  region: LayerRegion // a bare value too, stored only when it is not 'everywhere'
}

export type LayersConfigSection = {
  order: LayerId[] // the layers in the stack, back to front: index 0 is farthest, the last entry is in front
  meta: Record<LayerId, LayerMeta> // every type has an entry, in the stack or not (see layerStack.ts)
}

export type LogoType = typeof logoConfig.type_OPTIONS[number]

export type LogoConfigSection = {
  sprite: MultiselectItem // single-select via min:1,max:1
  threeD: CheckboxItem // off is flat: one plane that spins in the screen plane
  lean: CheckboxItem // leans toward the camera position
  type: SelectItem<LogoType> // Single, Zoom (the endless zoom, at the user Speed) or a Bloom shape (the logo as an IFS, logo-bloom.ts)
  bloomCopies: SliderItem // Bloom: children per copy
  bloomShrink: SliderItem // Bloom: each generation's size against its parent
  bloomReach: SliderItem // Bloom: how far out the children sit, in parent sizes
  bloomTwist: SliderItem // Bloom: extra turn per generation (degrees)
  bloomCycle: CheckboxItem // Bloom: a generation out per beat and back, instead of growing with the loudness
  size: SliderItem // multiplier on the logo's base size
  spinSpeed: SliderItem
  shake: SliderItem
  // The outline effects around the logo's shape: the people's, under the same names, so one pass draws either (PersonOutlines).
  contours: CheckboxItem
  contoursDirection: SelectItem<ContoursDirection>
  shockwave: CheckboxItem
  glow: CheckboxItem
  disperse: CheckboxItem
  reach: SliderItem // hundredths of the screen's height
  positionX: SliderItem // set by the logo pad, no row of its own
  positionY: SliderItem
  focusX: SliderItem // where the zoom dives in, set by the logo pad
  focusY: SliderItem
}

/**
 * What Auto may steer, one switch per area (see src/automode). Each area follows the song until the user takes it over; the root Auto
 * switch is all of them together, not a value of its own, so nothing can disagree with it. Areas follow the config categories they steer.
 */
export type AutoConfigSection = {
  effects: CheckboxItem
}

export type AutoArea = keyof AutoConfigSection

export const AUTO_AREAS: readonly AutoArea[] = ['effects']

/** The sections that belong to a layer rather than to the whole look (see layerSections). */
export type LayerSectionValues = {
  video: VideoConfigSection
  people: PeopleConfigSection
  fractal: FractalConfigSection
  orbit: OrbitConfigSection
  particle: ParticleConfigSection
  logo: LogoConfigSection
}

export type AppConfig = {
  user: UserConfigSection
  fractal: FractalConfigSection
  audio: AudioConfigSection
  effects: EffectsConfigSection
  color: ColorConfigSection
  particle: ParticleConfigSection
  orbit: OrbitConfigSection
  video: VideoConfigSection
  people: PeopleConfigSection
  layers: LayersConfigSection
  logo: LogoConfigSection
  auto: AutoConfigSection
  /** The sections of a second or later layer of a type, by its id. Nothing writes it while a stack holds one layer of each type. */
  instances?: Partial<Record<LayerId, Partial<LayerSectionValues>>>
}

const createLayerMeta = (enabled: boolean, blendMode: BlendMode = 'mask'): LayerMeta => ({
  enabled: { name: 'Enabled', type: 'checkbox', defaultValue: enabled, value: enabled },
  opacity: { name: 'Opacity', type: 'slider', defaultValue: layerConfig.OPACITY_DEFAULT, value: layerConfig.OPACITY_DEFAULT, min: layerConfig.OPACITY_MIN, max: layerConfig.OPACITY_MAX, step: layerConfig.OPACITY_STEP_SIZE },
  blendMode,
  region: 'everywhere',
})

const pd = audioConfig

export const configDefaults: AppConfig = {
  user: {
    speed: {
      name: 'Speed',
      description: 'How fast you travel through the orbit layers. It also sets how fast the logo zoom dives and how quickly the fractal shape morphs.',
      type: 'slider',
      defaultValue: userConfig.speed_DEFAULT,
      value: userConfig.speed_DEFAULT,
      min: userConfig.speed_MIN,
      max: userConfig.speed_MAX,
      step: userConfig.speed_STEP_SIZE,
    },
    rotationSpeed: {
      name: 'Rotation',
      description: 'How fast the layers spin. Negative spins them the other way and 0 holds them still.',
      type: 'slider',
      defaultValue: userConfig.rotationSpeed_DEFAULT,
      value: userConfig.rotationSpeed_DEFAULT,
      min: userConfig.rotationSpeed_MIN,
      max: userConfig.rotationSpeed_MAX,
      step: userConfig.rotationSpeed_STEP_SIZE,
    },
    scaleFactor: {
      name: 'Scale',
      description: 'How deep the orbit reaches in front of the camera. For the fractal it is the zoom, and the colored zones under the slider name its looks.',
      type: 'slider',
      defaultValue: userConfig.scaleFactor_DEFAULT,
      value: userConfig.scaleFactor_DEFAULT,
      min: userConfig.scaleFactor_MIN,
      max: userConfig.scaleFactor_MAX,
      step: userConfig.scaleFactor_STEP_SIZE,
    },
    sway: {
      name: 'Sway',
      description: 'How far the camera can be steered with the camera pad, the arrow keys and the mouse. 0 holds it still.',
      type: 'slider',
      defaultValue: userConfig.sway_DEFAULT,
      value: userConfig.sway_DEFAULT,
      min: userConfig.sway_MIN,
      max: userConfig.sway_MAX,
      step: userConfig.sway_STEP_SIZE,
    },
    reverseLean: { name: 'Reverse Lean', description: 'Flips which way steering pulls Orbit and the logo: the Orbit camera moves toward the pad (the vortex look) and the logo leans away. The fractal is unchanged.', type: 'checkbox', defaultValue: userConfig.reverseLean_DEFAULT, value: userConfig.reverseLean_DEFAULT },
  },
  fractal: {
    tour: {
      name: 'Morph',
      description: 'Morphs the fractal through the Type\'s best shapes, one into the next. Drag the Shape pad to pick a shape yourself, and double-click it to return to this slider.',
      type: 'slider',
      defaultValue: fractalConfig.tour_DEFAULT,
      value: fractalConfig.tour_DEFAULT,
      min: fractalConfig.tour_MIN,
      max: fractalConfig.tour_MAX,
      step: fractalConfig.tour_STEP_SIZE,
    },
    family: {
      name: 'Type',
      description: 'Which kind of fractal the layer draws. Each type has its own shapes to morph through, and its own shape map.',
      type: 'slider',
      defaultValue: fractalConfig.family_DEFAULT,
      value: fractalConfig.family_DEFAULT,
      min: fractalConfig.family_MIN,
      max: fractalConfig.family_MAX,
      step: fractalConfig.family_STEP_SIZE,
    },
    lockLayout: {
      name: 'Lock Layout',
      description: 'Holds the black area in place as the fractal dives, so a layer behind it stays in view while the detail swirls past. Off, it zooms straight in and the black area wanders.',
      type: 'checkbox',
      defaultValue: fractalConfig.lockLayout_DEFAULT,
      value: fractalConfig.lockLayout_DEFAULT,
    },
  },
  audio: {
    soundThreshold: {
      name: 'Threshold',
      description: 'How far a sound must jump above the recent level to count as a beat. Lower is more sensitive; higher needs a harder hit.',
      type: 'slider',
      defaultValue: pd.threshold_DEFAULT,
      value: pd.threshold_DEFAULT,
      min: pd.threshold_MIN,
      max: pd.threshold_MAX,
      step: pd.threshold_STEP_SIZE,
    },
    ignoreTime: {
      name: 'Ignore Time',
      description: 'How long, in milliseconds, another beat is ignored after one is found. Raise it if one hit is counted twice.',
      type: 'slider',
      defaultValue: pd.ignoreTime_DEFAULT,
      value: pd.ignoreTime_DEFAULT,
      min: pd.ignoreTime_MIN,
      max: pd.ignoreTime_MAX,
      step: pd.ignoreTime_STEP_SIZE,
    },
  },
  effects: {
    cyclone: { name: 'Cyclone', type: 'checkbox', defaultValue: visualizerConfig.cyclone, value: visualizerConfig.cyclone },
    wobWob: { name: 'Wob Wob', type: 'checkbox', defaultValue: visualizerConfig.wobwob, value: visualizerConfig.wobwob },
    switcheroo: { name: 'Switcheroo', type: 'checkbox', defaultValue: visualizerConfig.switcheroo, value: visualizerConfig.switcheroo },
    colorShift: { name: 'Color Shift', type: 'checkbox', defaultValue: visualizerConfig.colorShift, value: visualizerConfig.colorShift },
    glow: { name: 'Glow', type: 'checkbox', defaultValue: visualizerConfig.glow, value: visualizerConfig.glow },
    shockwave: { name: 'Shockwave', type: 'checkbox', defaultValue: visualizerConfig.shockwave, value: visualizerConfig.shockwave },
    rgbShift: { name: 'RGB Shift', type: 'checkbox', defaultValue: visualizerConfig.rgbShift, value: visualizerConfig.rgbShift },
    kaleidoscope: { name: 'Kaleidoscope', type: 'checkbox', defaultValue: visualizerConfig.kaleidoscope, value: visualizerConfig.kaleidoscope },
    kaleidoscopeSource: { name: 'Kaleidoscope Source', type: 'slider', defaultValue: visualizerConfig.kaleidoscopeSource_DEFAULT, value: visualizerConfig.kaleidoscopeSource_DEFAULT, min: visualizerConfig.kaleidoscopeSource_MIN, max: visualizerConfig.kaleidoscopeSource_MAX, step: visualizerConfig.kaleidoscopeSource_STEP_SIZE },
    kaleidoscopeMode: { name: 'Kaleidoscope Mode', type: 'slider', defaultValue: visualizerConfig.kaleidoscopeMode_DEFAULT, value: visualizerConfig.kaleidoscopeMode_DEFAULT, min: visualizerConfig.kaleidoscopeMode_MIN, max: visualizerConfig.kaleidoscopeMode_MAX, step: visualizerConfig.kaleidoscopeMode_STEP_SIZE },
    kaleidoscopeCount: { name: 'Kaleidoscope Count', type: 'slider', defaultValue: visualizerConfig.kaleidoscopeCount_DEFAULT, value: visualizerConfig.kaleidoscopeCount_DEFAULT, min: visualizerConfig.kaleidoscopeCount_MIN, max: visualizerConfig.kaleidoscopeCount_MAX, step: visualizerConfig.kaleidoscopeCount_STEP_SIZE },
  },
  color: {
    saturation: { name: 'Saturation', description: 'How vivid the colors are, from gray at the lowest to the full palette colors.', type: 'slider', defaultValue: colorConfig.saturation_DEFAULT, value: colorConfig.saturation_DEFAULT, min: colorConfig.saturation_MIN, max: colorConfig.saturation_MAX, step: colorConfig.saturation_STEP_SIZE },
    rangeStart: { name: 'Range Start', type: 'slider', defaultValue: colorConfig.rangeStart_DEFAULT, value: colorConfig.rangeStart_DEFAULT, min: colorConfig.rangeStart_MIN, max: colorConfig.rangeStart_MAX, step: colorConfig.rangeStart_STEP_SIZE },
    rangeEnd: { name: 'Range End', type: 'slider', defaultValue: colorConfig.rangeEnd_DEFAULT, value: colorConfig.rangeEnd_DEFAULT, min: colorConfig.rangeEnd_MIN, max: colorConfig.rangeEnd_MAX, step: colorConfig.rangeEnd_STEP_SIZE },
    palette: { name: 'Palette', type: 'multiselect', defaultValue: [colorConfig.palette_DEFAULT], value: [colorConfig.palette_DEFAULT], min: 1, max: 1 },
    customStops: { name: 'Custom Colors', type: 'multiselect', defaultValue: [...colorConfig.customStops_DEFAULT], value: [...colorConfig.customStops_DEFAULT], min: colorConfig.customStops_MIN, max: colorConfig.customStops_MAX },
    paletteCycles: { name: 'Cycles', description: 'How many times the palette repeats across the fractal, and how many colors each orbit layer takes from it.', type: 'slider', defaultValue: colorConfig.paletteCycles_DEFAULT, value: colorConfig.paletteCycles_DEFAULT, min: colorConfig.paletteCycles_MIN, max: colorConfig.paletteCycles_MAX, step: colorConfig.paletteCycles_STEP_SIZE },
    palettePhase: { name: 'Phase', description: 'Slides where the palette starts, so the same colors land in different places.', type: 'slider', defaultValue: colorConfig.palettePhase_DEFAULT, value: colorConfig.palettePhase_DEFAULT, min: colorConfig.palettePhase_MIN, max: colorConfig.palettePhase_MAX, step: colorConfig.palettePhase_STEP_SIZE },
    paletteReverse: { name: 'Reverse', description: 'Plays the palette backward.', type: 'checkbox', defaultValue: false, value: false },
    paletteHardEdge: { name: 'Hard Edge', description: 'Leaves the seam where the palette wraps. Normally a palette that does not end where it starts is played out and back so it wraps smoothly.', type: 'checkbox', defaultValue: false, value: false },
  },
  particle: {
    particleSize: { name: 'Size', description: 'How big each particle sprite is. Changing it rebuilds the particle system.', type: 'slider', defaultValue: particleConfig.size_DEFAULT, value: particleConfig.size_DEFAULT, min: particleConfig.size_MIN, max: particleConfig.size_MAX, step: particleConfig.size_STEP_SIZE },
    particlesPerLayer: { name: 'Count', description: 'How many particles each layer has. More look denser and cost more GPU, and changing it rebuilds the particle system.', type: 'slider', defaultValue: particleConfig.particles_DEFAULT, value: particleConfig.particles_DEFAULT, min: particleConfig.particles_MIN, max: particleConfig.particles_MAX, step: particleConfig.particles_STEP_SIZE },
    layers: { name: 'Layers', description: 'How many separate sets of particles each level has. Each set gets its own color and, with Cyclone, its own spin. Changing it rebuilds the particle system.', type: 'slider', defaultValue: particleConfig.layers_DEFAULT, value: particleConfig.layers_DEFAULT, min: particleConfig.layers_MIN, max: particleConfig.layers_MAX, step: particleConfig.layers_STEP_SIZE },
    levels: { name: 'Levels', description: 'How many depth steps the layers are stacked in, front to back. More fill more of the depth and cost more GPU, and changing it rebuilds the particle system.', type: 'slider', defaultValue: particleConfig.levels_DEFAULT, value: particleConfig.levels_DEFAULT, min: particleConfig.levels_MIN, max: particleConfig.levels_MAX, step: particleConfig.levels_STEP_SIZE },
    sprites: { name: 'Sprites', type: 'multiselect', defaultValue: [...particleConfig.sprites_DEFAULT], value: [...particleConfig.sprites_DEFAULT], min: particleConfig.sprites_MIN, max: particleConfig.sprites_MAX },
  },
  orbit: {
    kind: { name: 'Type', description: 'Which kind of orbit the particles trace. Each type reads the five shape knobs its own way.', type: 'slider', defaultValue: orbitConfig.KIND_DEFAULT, value: orbitConfig.KIND_DEFAULT, min: orbitConfig.KIND_MIN, max: orbitConfig.KIND_MAX, step: orbitConfig.KIND_STEP_SIZE },
    a: { name: 'Radius', description: 'The overall size of the orbit. Higher values spread it outward.', type: 'slider', defaultValue: orbitConfig.A_DEFAULT, value: orbitConfig.A_DEFAULT, min: orbitConfig.A_MIN, max: orbitConfig.A_MAX, step: orbitConfig.A_STEP_SIZE },
    b: { name: 'Spread', description: 'How densely or loosely the pattern is spread out.', type: 'slider', defaultValue: orbitConfig.B_DEFAULT, value: orbitConfig.B_DEFAULT, min: orbitConfig.B_MIN, max: orbitConfig.B_MAX, step: orbitConfig.B_STEP_SIZE },
    c: { name: 'Sharpness', description: 'How soft or sharp the edges between the orbit arms are. Low is gradual and high is more defined.', type: 'slider', defaultValue: orbitConfig.C_DEFAULT, value: orbitConfig.C_DEFAULT, min: orbitConfig.C_MIN, max: orbitConfig.C_MAX, step: orbitConfig.C_STEP_SIZE },
    d: { name: 'Shift', description: 'Pulls more particles toward the center as it rises.', type: 'slider', defaultValue: orbitConfig.D_DEFAULT, value: orbitConfig.D_DEFAULT, min: orbitConfig.D_MIN, max: orbitConfig.D_MAX, step: orbitConfig.D_STEP_SIZE },
    e: { name: 'Drift', description: 'At 0 the orbit is most symmetric. Higher values favor one side, gradually changing the shape and density of the pattern.', type: 'slider', defaultValue: orbitConfig.E_DEFAULT, value: orbitConfig.E_DEFAULT, min: orbitConfig.E_MIN, max: orbitConfig.E_MAX, step: orbitConfig.E_STEP_SIZE },
  },
  video: {
    clips: [...videoConfig.clips],
    allClips: [...videoConfig.allClips],
    index: videoConfig.index,
  },
  people: {
    trail: {
      name: 'Trail',
      description: 'What the people in the Video leave behind them as they move.',
      type: 'select',
      defaultValue: peopleConfig.trail_DEFAULT,
      value: peopleConfig.trail_DEFAULT,
      options: peopleConfig.trail_OPTIONS,
      labels: ['Off', 'Smear', 'Echoes', 'Color'],
      optionDescriptions: [
        'No trail.',
        'Movement leaves a soft streak that fades out.',
        'Six copies of the person, each further back in time and fainter.',
        'Six copies of the person, each further back in time and tinted from the palette.',
      ],
    },
    trailLength: { name: 'Length', description: 'How far back the trail reaches, in seconds.', type: 'slider', defaultValue: peopleConfig.trailLength_DEFAULT, value: peopleConfig.trailLength_DEFAULT, min: peopleConfig.trailLength_MIN, max: peopleConfig.trailLength_MAX, step: peopleConfig.trailLength_STEP_SIZE },
    trailSilhouette: { name: 'Silhouette', description: 'The trail is the flat shape of the person instead of their picture: in palette colors with Color, dark with the others.', type: 'checkbox', defaultValue: peopleConfig.trailSilhouette_DEFAULT, value: peopleConfig.trailSilhouette_DEFAULT },
    trailMask: { name: 'Mask Layers', description: 'The other layers take the trail for the person: one on Background stays out of it and one on People shows in it. Off, they go by the person alone.', type: 'checkbox', defaultValue: peopleConfig.trailMask_DEFAULT, value: peopleConfig.trailMask_DEFAULT },
    contours: { name: 'Contours', description: 'The outline echoes with the music: every beat sends out a new line in the next palette color.', type: 'checkbox', defaultValue: peopleConfig.contours_DEFAULT, value: peopleConfig.contours_DEFAULT },
    contoursDirection: {
      name: 'Direction',
      description: 'Which way the Contours and the Shockwave travel.',
      type: 'select',
      defaultValue: peopleConfig.contoursDirection_DEFAULT,
      value: peopleConfig.contoursDirection_DEFAULT,
      options: peopleConfig.contoursDirection_OPTIONS,
      labels: ['Out', 'In'],
      optionDescriptions: ['Contours and Shockwave travel out from the outline.', 'Contours and Shockwave close in on the middle of the body.'],
    },
    shockwave: { name: 'Shockwave', description: 'On a beat, a ring in the shape of the outline bursts from it and bends everything it passes.', type: 'checkbox', defaultValue: peopleConfig.shockwave_DEFAULT, value: peopleConfig.shockwave_DEFAULT },
    glow: { name: 'Glow', description: 'Light around the outline that swells with the beat.', type: 'checkbox', defaultValue: peopleConfig.glow_DEFAULT, value: peopleConfig.glow_DEFAULT },
    disperse: { name: 'Disperse', description: 'On a beat, the edge of the person breaks into sharp pieces that fly outward, and what is behind them shows through. Then they come back.', type: 'checkbox', defaultValue: peopleConfig.disperse_DEFAULT, value: peopleConfig.disperse_DEFAULT },
    reach: { name: 'Reach', description: 'How far from the outline its effects reach, as a share of the height of the screen.', type: 'slider', defaultValue: peopleConfig.reach_DEFAULT, value: peopleConfig.reach_DEFAULT, min: peopleConfig.reach_MIN, max: peopleConfig.reach_MAX, step: peopleConfig.reach_STEP_SIZE },
    thirdEye: { name: 'Third eye', description: 'The logo sits on the forehead of the largest person, sized to the head and tilted with it. Its Spin pauses meanwhile, and dragging the logo turns this off.', type: 'checkbox', defaultValue: peopleConfig.thirdEye_DEFAULT, value: peopleConfig.thirdEye_DEFAULT },
    tunnel: { name: 'Tunnel', description: 'The far end of the Orbit tunnel and the center of the fractal stay behind the head of the largest person, on top of the camera steering.', type: 'checkbox', defaultValue: peopleConfig.tunnel_DEFAULT, value: peopleConfig.tunnel_DEFAULT },
    lean: { name: 'Lean', description: 'Orbit and the fractal tilt with the body of the largest person, on top of Rotation.', type: 'checkbox', defaultValue: peopleConfig.lean_DEFAULT, value: peopleConfig.lean_DEFAULT },
  },
  layers: {
    order: [...layerConfig.ORDER_DEFAULT],
    meta: {
      video: createLayerMeta(true),
      fractal: createLayerMeta(true),
      orbit: createLayerMeta(true, 'screen'),
      logo: createLayerMeta(true, 'over'),
    },
  },
  logo: {
    sprite: { name: 'Sprite', type: 'multiselect', defaultValue: [logoConfig.sprite_DEFAULT], value: [logoConfig.sprite_DEFAULT], min: 1, max: 1 },
    threeD: { name: '3D', description: 'On, the logo turns in 3D. Off, it is flat and spins in the screen plane.', type: 'checkbox', defaultValue: logoConfig.threeD_DEFAULT, value: logoConfig.threeD_DEFAULT },
    lean: { name: 'Lean', description: 'Tilts the logo toward the camera position, so it follows the camera pad.', type: 'checkbox', defaultValue: logoConfig.lean_DEFAULT, value: logoConfig.lean_DEFAULT },
    type: {
      name: 'Type',
      description: 'How the logo is drawn: on its own, as an endless zoom, or as a bloom of smaller copies in one of four shapes.',
      type: 'select',
      defaultValue: logoConfig.type_DEFAULT,
      value: logoConfig.type_DEFAULT,
      options: logoConfig.type_OPTIONS,
      labels: ['Single', 'Zoom', 'Ring', 'Edge', 'Tree', 'Spiral'],
      optionDescriptions: [
        'The logo on its own.',
        'Keeps zooming into the logo image, at a rate that follows Speed. The dot on the Logo pad sets where it dives in.',
        ...BLOOM_SHAPES.map(({ description }) => description),
      ],
    },
    bloomCopies: { name: 'Copies', description: 'How many copies each logo spawns: around it for Ring and Edge (Ring at 3 is a Sierpinski triangle), branches for Tree, arms for Spiral.', type: 'slider', defaultValue: logoConfig.bloomCopies_DEFAULT, value: logoConfig.bloomCopies_DEFAULT, min: logoConfig.bloomCopies_MIN, max: logoConfig.bloomCopies_MAX, step: logoConfig.bloomCopies_STEP_SIZE },
    bloomShrink: { name: 'Shrink', description: 'How big each copy is next to the one it grew from. Higher keeps the copies big and the bloom deep.', type: 'slider', defaultValue: logoConfig.bloomShrink_DEFAULT, value: logoConfig.bloomShrink_DEFAULT, min: logoConfig.bloomShrink_MIN, max: logoConfig.bloomShrink_MAX, step: logoConfig.bloomShrink_STEP_SIZE },
    bloomReach: { name: 'Reach', description: 'How far out the copies sit from the one they grew from, in its sizes from its middle. Edge and Tree grow off its edge, so above 1 leaves a gap and below 1 tucks them in.', type: 'slider', defaultValue: logoConfig.bloomReach_DEFAULT, value: logoConfig.bloomReach_DEFAULT, min: logoConfig.bloomReach_MIN, max: logoConfig.bloomReach_MAX, step: logoConfig.bloomReach_STEP_SIZE },
    bloomTwist: { name: 'Twist', description: 'How much further each step turns, in degrees. Up curls Spiral tighter; about -26 sends its arms straight out.', type: 'slider', defaultValue: logoConfig.bloomTwist_DEFAULT, value: logoConfig.bloomTwist_DEFAULT, min: logoConfig.bloomTwist_MIN, max: logoConfig.bloomTwist_MAX, step: logoConfig.bloomTwist_STEP_SIZE },
    bloomCycle: { name: 'Cycle', description: 'On, the bloom grows one step out on every beat until full, then back in. Off, it swells with how loud each hit is.', type: 'checkbox', defaultValue: logoConfig.bloomCycle_DEFAULT, value: logoConfig.bloomCycle_DEFAULT },
    size: { name: 'Size', description: 'How big the logo is, as a multiple of its base size.', type: 'slider', defaultValue: logoConfig.size_DEFAULT, value: logoConfig.size_DEFAULT, min: logoConfig.size_MIN, max: logoConfig.size_MAX, step: logoConfig.size_STEP_SIZE },
    spinSpeed: { name: 'Spin Speed', description: 'How fast the logo spins. 0 holds it still and negative spins it the other way. With Zoom on it twists the zoom into a spiral, tighter the faster it spins.', type: 'slider', defaultValue: logoConfig.spinSpeed_DEFAULT, value: logoConfig.spinSpeed_DEFAULT, min: logoConfig.spinSpeed_MIN, max: logoConfig.spinSpeed_MAX, step: logoConfig.spinSpeed_STEP_SIZE },
    shake: { name: 'Shake', description: 'How hard the logo jitters on a beat.', type: 'slider', defaultValue: logoConfig.shake_DEFAULT, value: logoConfig.shake_DEFAULT, min: logoConfig.shake_MIN, max: logoConfig.shake_MAX, step: logoConfig.shake_STEP_SIZE },
    contours: { name: 'Contours', description: 'The logo\'s outline echoes with the music: every beat sends out a new line in the next palette color.', type: 'checkbox', defaultValue: logoConfig.contours_DEFAULT, value: logoConfig.contours_DEFAULT },
    contoursDirection: {
      name: 'Direction',
      description: 'Which way the Contours and the Shockwave travel.',
      type: 'select',
      defaultValue: logoConfig.contoursDirection_DEFAULT,
      value: logoConfig.contoursDirection_DEFAULT,
      options: logoConfig.contoursDirection_OPTIONS,
      labels: ['Out', 'In'],
      optionDescriptions: ['Contours and Shockwave travel out from the outline.', 'Contours and Shockwave close in on the middle of the logo.'],
    },
    shockwave: { name: 'Shockwave', description: 'On a beat, a ring in the logo\'s shape bursts from its outline and bends everything it passes.', type: 'checkbox', defaultValue: logoConfig.shockwave_DEFAULT, value: logoConfig.shockwave_DEFAULT },
    glow: { name: 'Glow', description: 'Light around the logo\'s outline that swells with the beat.', type: 'checkbox', defaultValue: logoConfig.glow_DEFAULT, value: logoConfig.glow_DEFAULT },
    disperse: { name: 'Disperse', description: 'On a beat, the edge of the logo breaks into sharp pieces that fly outward, and what is behind it shows through. Then they come back.', type: 'checkbox', defaultValue: logoConfig.disperse_DEFAULT, value: logoConfig.disperse_DEFAULT },
    reach: { name: 'Outline Reach', description: 'How far from the logo\'s outline its outline effects reach, as a share of the height of the screen.', type: 'slider', defaultValue: logoConfig.reach_DEFAULT, value: logoConfig.reach_DEFAULT, min: logoConfig.reach_MIN, max: logoConfig.reach_MAX, step: logoConfig.reach_STEP_SIZE },
    positionX: { name: 'Position X', type: 'slider', defaultValue: logoConfig.positionX_DEFAULT, value: logoConfig.positionX_DEFAULT, min: logoConfig.positionX_MIN, max: logoConfig.positionX_MAX, step: logoConfig.positionX_STEP_SIZE },
    positionY: { name: 'Position Y', type: 'slider', defaultValue: logoConfig.positionY_DEFAULT, value: logoConfig.positionY_DEFAULT, min: logoConfig.positionY_MIN, max: logoConfig.positionY_MAX, step: logoConfig.positionY_STEP_SIZE },
    focusX: { name: 'Focus X', type: 'slider', defaultValue: logoConfig.focusX_DEFAULT, value: logoConfig.focusX_DEFAULT, min: logoConfig.focusX_MIN, max: logoConfig.focusX_MAX, step: logoConfig.focusX_STEP_SIZE },
    focusY: { name: 'Focus Y', type: 'slider', defaultValue: logoConfig.focusY_DEFAULT, value: logoConfig.focusY_DEFAULT, min: logoConfig.focusY_MIN, max: logoConfig.focusY_MAX, step: logoConfig.focusY_STEP_SIZE },
  },
  auto: {
    effects: { name: 'Auto Effects', description: 'Auto steers the kaleidoscope with the song: mirrors build up through a buildup, land big on a drop and go away in a groove or a break.', type: 'checkbox', defaultValue: true, value: true },
  },
}
