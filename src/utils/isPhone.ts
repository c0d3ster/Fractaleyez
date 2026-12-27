/** The short side of the largest phones, in CSS pixels, with room to spare. Tablets start at about 740. */
const PHONE_SHORT_SIDE = 600

/** A phone, however it is held, unlike `isMobileShell`, which is about how much room the page has right now. */
export const isPhone = (): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) <= PHONE_SHORT_SIDE
}
