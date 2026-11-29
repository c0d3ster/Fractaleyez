// The mobile shell's "On-screen controls" setting: how much UI shows over the visual. Gestures work the same in every mode, and a
// long-press opens the menu in every mode.

export const CONTROLS_MODES = ['full', 'limited', 'none'] as const
export type ControlsMode = typeof CONTROLS_MODES[number]

export const CONTROLS_MODE_DEFAULT: ControlsMode = 'full'

export const isControlsMode = (value: unknown): value is ControlsMode =>
  typeof value === 'string' && CONTROLS_MODES.some((mode) => mode === value)

/** The picker's rows (the account sheet), in order. */
export const CONTROLS_MODE_OPTIONS: readonly { mode: ControlsMode; title: string; description: string }[] = [
  { mode: 'full', title: 'Full', description: 'Menu and layer buttons, plus the full control (camera pad, spin dial, sliders) while you gesture. Best for learning.' },
  { mode: 'limited', title: 'Limited', description: 'A small control in the corner while you gesture. Tap the bottom edge for the bar, long-press for the menu.' },
  { mode: 'none', title: 'None', description: 'Nothing on screen while you watch. Tap the bottom edge for the bar, long-press anywhere for the menu.' },
]

/** The bar and badge fade after this long without a touch. */
export const CONTROLS_FADE_MS = 3000

export type GestureReadout = 'full' | 'compact' | 'none'

export type ControlsVisibility = {
  /** The bottom bar with the menu, layer and effect buttons: rendered in every mode, but never while a sheet is open (the sheet covers its place). */
  bar: boolean
  /** The account badge, top-right. */
  badge: boolean
  /** Whether the bar and badge fade after `CONTROLS_FADE_MS` without a touch (never while the menu is open). */
  fadeWhenIdle: boolean
  /**
   * Full: the bar and badge show at load and when the menu closes, then fade; a tap in the bar's strip or the badge's corner wakes
   * them. Limited and None: they rest faded (at load, when the menu closes, and during a gesture), and only a tap in the bar's strip
   * brings them up for the fade time.
   */
  restsShown: boolean
  /** What shows during a gesture: the full desktop control with the info line, the same controls smaller in the corner, or nothing. */
  readout: GestureReadout
}

const READOUT: Record<ControlsMode, GestureReadout> = { full: 'full', limited: 'compact', none: 'none' }

/** What the shell shows in `mode`. Every mode has the bar and badge; only Full shows them at rest. While a sheet is open the bar is hidden in every mode (it never shows faintly through the sheet) and the badge stays up so the setting is reachable. */
export const controlsVisibility = (mode: ControlsMode, menuOpen: boolean): ControlsVisibility => ({
  bar: !menuOpen,
  badge: true,
  fadeWhenIdle: !menuOpen,
  restsShown: mode === 'full',
  readout: READOUT[mode],
})
