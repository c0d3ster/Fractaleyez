import { BlendMode, LayerId, LayerRegion, LayersConfigSection, PeopleConfigSection } from '../../config/configDefaults'
import { isTypeOn } from '../../config/layerStack'
import { isLiveClip } from '../../config/video.config'
import type { PeopleSourceKind } from '../person-mask'

export type LayerPlanEntry = {
  key: LayerId
  opacity: number
  blendMode: BlendMode
  region: LayerRegion
}

/** Opacity a layer is heading toward: its configured opacity if enabled, else 0 (a layer that left the stack is never enabled). */
export const targetOpacity = (
  meta: LayersConfigSection['meta'],
  key: LayerId,
): number => (meta[key]?.enabled.value ? meta[key].opacity.value : 0)

/**
 * The layers to draw this frame, front to back (the compositor's accumulation order). A layer at zero opacity is
 * left out entirely, so it costs no render and takes no composite slot. `effective` overrides the target opacity
 * for layers mid-fade.
 */
export const planLayers = (
  order: readonly LayerId[],
  meta: LayersConfigSection['meta'],
  effective: Partial<Record<LayerId, number>> = {},
): LayerPlanEntry[] =>
  [...order]
    .reverse()
    .map((key) => ({
      key,
      opacity: effective[key] ?? targetOpacity(meta, key),
      blendMode: meta[key]?.blendMode ?? 'mask',
      region: meta[key]?.region ?? 'everywhere',
    }))
    .filter(({ opacity }) => opacity > 0)

/** Whether a layer that is on has a region. One that is off, out of the stack or at opacity 0 doesn't count. */
export const wantsRegions = (order: readonly LayerId[], meta: LayersConfigSection['meta']): boolean =>
  order.some((key) => targetOpacity(meta, key) > 0 && meta[key]?.region !== 'everywhere')

/** Whether a look has an outline effect on: Contours, Shockwave, Glow or Disperse. They are drawn over the finished stack, whatever Video's opacity. */
export const usesOutlines = ({ contours, shockwave, glow, disperse }: Pick<PeopleConfigSection, 'contours' | 'shockwave' | 'glow' | 'disperse'>): boolean =>
  contours.value || shockwave.value || glow.value || disperse.value

/** Whether Tunnel has something to move: it is on and so is an Orbit or a Fractal layer. */
export const usesTunnel = (layers: LayersConfigSection, { tunnel }: Pick<PeopleConfigSection, 'tunnel'>): boolean =>
  tunnel.value && (isTypeOn(layers, 'orbit') || isTypeOn(layers, 'fractal'))

/** Whether Lean has something to tilt: it is on and so is an Orbit or a Fractal layer. */
export const usesLean = (layers: LayersConfigSection, { lean }: Pick<PeopleConfigSection, 'lean'>): boolean =>
  lean.value && (isTypeOn(layers, 'orbit') || isTypeOn(layers, 'fractal'))

/** Whether the Third eye has a logo to place: it is on and so is a Logo layer. It never adds or enables one. */
export const usesThirdEye = (layers: LayersConfigSection, { thirdEye }: Pick<PeopleConfigSection, 'thirdEye'>): boolean => thirdEye.value && isTypeOn(layers, 'logo')

/** Whether a look follows someone's head: the Third eye, Tunnel or Lean, with a layer to act on. Without one its chip is dimmed and nothing is looked for. */
export const usesFollow = (layers: LayersConfigSection, people: Pick<PeopleConfigSection, 'thirdEye' | 'tunnel' | 'lean'>): boolean =>
  usesThirdEye(layers, people) || usesTunnel(layers, people) || usesLean(layers, people)

/**
 * Whether the logo is the Third eye's to place: it is on, with a Logo layer, a Video layer that shows something to find the head in and a
 * people model that can find it (`canFind`, canFindPeople). The Logo Pad then says so, and a drag of the logo turns the Third eye off
 * as it takes the logo along. True with nobody in frame too, where the logo waits at its stored place. `isOnHead` is whether the logo is drawn
 * off its stored place now, on a head or easing back from one, where a press on the visual takes it from where it is drawn.
 */
export const logoFollows = (
  layers: LayersConfigSection,
  people: Pick<PeopleConfigSection, 'thirdEye'>,
  clips: readonly string[],
  { canFind, isOnHead = false }: { canFind: boolean; isOnHead?: boolean },
): boolean => isOnHead || (canFind && usesThirdEye(layers, people) && peopleSourceKind(layers, clips) !== null)

/**
 * Whether a people effect of the Video layer needs to know where the people are, with no region set. With Video off or out of the stack
 * there is nobody to find, so nothing does. At opacity 0 Video still counts for an outline, which can show with no picture, and for the
 * Follow effects, which move other layers. A Trail does not: it is drawn with Video's opacity, so none can show. An effect that is added to
 * the People tab adds its own switch here.
 */
export const effectsUseMask = (layers: LayersConfigSection, people: PeopleConfigSection): boolean =>
  isTypeOn(layers, 'video') && ((people.trail.value !== 'off' && targetOpacity(layers.meta, 'video') > 0) || usesOutlines(people) || usesFollow(layers, people))

/** Whether a look uses the people mask: a layer that is on has a region, or a people effect is on. */
export const usesPeopleMask = (layers: LayersConfigSection, people: PeopleConfigSection): boolean =>
  wantsRegions(layers.order, layers.meta) || effectsUseMask(layers, people)

/** What a look's regions find people in: what its Video layer shows, or null when that shows nothing. At opacity 0 it still counts. */
export const peopleSourceKind = (layers: LayersConfigSection, clips: readonly string[]): PeopleSourceKind | null => {
  if (!isTypeOn(layers, 'video') || clips.length === 0) return null
  return clips.some(isLiveClip) ? 'camera' : 'clip'
}

/** Whether anything drawn this frame needs to know where the people are. */
export const usesRegions = (planned: readonly LayerPlanEntry[]): boolean => planned.some(({ region }) => region !== 'everywhere')
