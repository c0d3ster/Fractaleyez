import type { DisplayKey } from '../../config/layers'

// How the tour opens the desktop sidebar without a reference to it, like mobile/menuBus.ts for the sheets.

/** A section of the sidebar: its presets on top, the list of layers with every section folded, or one under Configuration. */
export type SidebarSection = 'presets' | 'layers' | DisplayKey

type Listener = (section: SidebarSection | undefined) => void

const openListeners = new Set<Listener>()
const unfoldListeners = new Set<(section: DisplayKey) => void>()
const closeListeners = new Set<() => void>()

const subscribe = <T>(set: Set<T>, listener: T): (() => void) => {
  set.add(listener)
  return () => {
    set.delete(listener)
  }
}

/** Opens the sidebar, with `section` unfolded and scrolled to when given. */
export const openSidebar = (section?: SidebarSection): void => openListeners.forEach((listener) => listener(section))

export const subscribeOpenSidebar = (listener: Listener): (() => void) => subscribe(openListeners, listener)

/** Unfolds `section` and changes nothing else: the others stay as they are, nothing scrolls, and a closed sidebar stays closed. */
export const unfoldSection = (section: DisplayKey): void => unfoldListeners.forEach((listener) => listener(section))

export const subscribeUnfoldSection = (listener: (section: DisplayKey) => void): (() => void) => subscribe(unfoldListeners, listener)

export const closeSidebar = (): void => closeListeners.forEach((listener) => listener())

export const subscribeCloseSidebar = (listener: () => void): (() => void) => subscribe(closeListeners, listener)
