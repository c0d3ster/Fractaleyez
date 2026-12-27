import type { CameraFacing, CameraState } from '../../visualization/camera-source'

// The settings each one-slider section of a layer's page in the menu sheet shows (docs/mobile-design/OrbitShape.html, OrbitParticles.html;
// the logo's follow docs/prd/layer-picker.md), and the Video page's camera line. Pure, so the defaults are tested without a DOM. The pages'
// sub-tabs are the expanded view's too: config/subTabs.ts.

export type OneSliderSet = { section: 'orbit' | 'particle' | 'logo' | 'color'; items: readonly string[]; label: string }

/** The settings of each one-slider section, in button order (the first is selected when it opens). */
export const ONE_SLIDER_SETS = {
  orbitShape: { section: 'orbit', items: ['a', 'b', 'c', 'd', 'e'], label: 'Orbit shape' },
  orbitParticles: { section: 'particle', items: ['particlesPerLayer', 'particleSize', 'layers', 'levels'], label: 'Particles' },
  logoMotion: { section: 'logo', items: ['size', 'spinSpeed', 'shake', 'reach'], label: 'Logo motion' },
  // The Shape tab, while a Bloom shape is picked.
  logoBloom: { section: 'logo', items: ['bloomCopies', 'bloomShrink', 'bloomReach', 'bloomTwist'], label: 'Bloom' },
  // The Color tab (ColorTab.html), under the palettes and the range bar.
  color: { section: 'color', items: ['paletteCycles', 'palettePhase', 'saturation'], label: 'Color' },
} as const satisfies Record<string, OneSliderSet>

/** The selected setting of a one-slider section: the one picked if the section has it, otherwise its first. */
export const resolveOneSliderItem = (items: readonly string[], picked: string | null): string =>
  (picked !== null && items.includes(picked) ? picked : items[0] ?? '')

type CameraLineState = Pick<CameraState, 'status' | 'error' | 'facing'>

/** The camera stopped for good (access blocked, no camera support): not a drop it is still retrying, whose message ends in `…`. */
export const cameraGaveUp = ({ status, error }: CameraLineState): boolean => status === 'error' && !(error ?? '').endsWith('…')

const FACING_NAMES: Record<CameraFacing, string> = { user: 'front', environment: 'rear' }

/** The Video page's info line under the camera switch. A camera that gave up keeps saying why after its switch turned off. */
export const cameraLine = (state: CameraLineState, active: boolean): string => {
  if (state.status === 'error' && state.error && (active || cameraGaveUp(state))) return state.error
  if (!active) return 'Off. Turn it on to show a camera on the video layer.'
  if (state.status === 'live') return `Live from the ${state.facing ? `${FACING_NAMES[state.facing]} ` : ''}camera.`
  return 'Starting the camera…'
}
