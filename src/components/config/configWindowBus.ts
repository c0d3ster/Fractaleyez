// How the tour opens the expanded config window without a reference to App, like sidebar/sidebarBus.ts.

const listeners = new Set<() => void>()

/** Opens the window. One that is open stays open, unlike with the sidebar's button or M. */
export const openConfigWindow = (): void => listeners.forEach((listener) => listener())

export const subscribeOpenConfigWindow = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
