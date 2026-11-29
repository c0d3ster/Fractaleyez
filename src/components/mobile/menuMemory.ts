import { CLOSED_MENU, type MenuSheetState } from './menuSheetState'

// Where the menu was left, kept for the page's life (a reload starts fresh, on Presets): the sheet's state, in case the shell
// remounts the sheet, and the selected setting of each one-slider section, whose buttons unmount with the sheet's body.

let lastMenu: MenuSheetState = CLOSED_MENU
const sliderPicks = new Map<string, string>()

/** The menu as it was last left, closed. */
export const rememberedMenu = (): MenuSheetState => (lastMenu.open ? { ...lastMenu, open: false } : lastMenu)

export const rememberMenu = (state: MenuSheetState): void => { lastMenu = state }

/** The setting last picked in a one-slider section (by its config section), or null when none was. */
export const rememberedSliderItem = (section: string): string | null => sliderPicks.get(section) ?? null

export const rememberSliderItem = (section: string, item: string): void => { sliderPicks.set(section, item) }

/** For tests: forgets everything. */
export const forgetMenuMemory = (): void => {
  lastMenu = CLOSED_MENU
  sliderPicks.clear()
}
