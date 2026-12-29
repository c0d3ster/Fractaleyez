/** Marks the picker of an option group; while one of its options is previewed, only this picker stays usable. */
export const OPTION_PICKER_ATTRIBUTE = 'data-option-picker'

export const optionPickerSelector = (group: string): string => `[${OPTION_PICKER_ATTRIBUTE}="${group}"]`

/**
 * Makes everything under `root` inert except what matches `open`, by marking the elements beside the path to it (an inert ancestor can't be
 * undone further down). Without a match all of `root` is inert. Follows elements that come and go, until the returned function undoes it.
 */
export const lockAround = (root: HTMLElement, open: string | null): (() => void) => {
  const marked = new Set<Element>()
  const mark = (element: Element): void => {
    if (element.hasAttribute('inert')) return
    element.setAttribute('inert', '')
    marked.add(element)
  }
  const unmark = (element: Element): void => {
    if (marked.delete(element)) element.removeAttribute('inert')
  }
  const lock = (element: Element, pickers: readonly Element[]): void => {
    if (!pickers.some((picker) => element.contains(picker))) {
      mark(element)
      return
    }
    unmark(element)
    if (pickers.includes(element)) return
    for (const child of element.children) lock(child, pickers)
  }
  const apply = (): void => lock(root, open ? [...root.querySelectorAll(open)] : [])
  apply()
  const observer = open ? new MutationObserver(apply) : null
  observer?.observe(root, { childList: true, subtree: true })
  return () => {
    observer?.disconnect()
    ;[...marked].forEach(unmark)
  }
}
