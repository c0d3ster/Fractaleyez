const copySheet = (styleSheet: CSSStyleSheet, targetDoc: Document): void => {
  if (styleSheet.href) {
    // for <link> elements loading CSS from a URL
    const newLinkEl = targetDoc.createElement('link')
    newLinkEl.rel = 'stylesheet'
    newLinkEl.href = styleSheet.href
    targetDoc.head.appendChild(newLinkEl)
  } else if (styleSheet.cssRules && styleSheet.cssRules.length > 0) {
    // for <style> elements
    const newStyleEl = targetDoc.createElement('style')
    Array.from(styleSheet.cssRules).forEach(cssRule => {
      // write the text of each rule into the body of the style element
      newStyleEl.appendChild(targetDoc.createTextNode(cssRule.cssText))
    })
    targetDoc.head.appendChild(newStyleEl)
  }
}

/**
 * Copies the page's styles into the pop-out, and each one that is added while it is open: a lazy chunk brings its CSS with it (the BeatSense
 * HUDs' load when they are first shown), and it only ever lands in the main document. Returns what stops it.
 */
export const mirrorStyles = (sourceDoc: Document, targetDoc: Document): (() => void) => {
  const copied = new Set<CSSStyleSheet>()
  const copyNew = (): void => {
    Array.from(sourceDoc.styleSheets).forEach((styleSheet) => {
      if (copied.has(styleSheet)) return
      copied.add(styleSheet)
      copySheet(styleSheet, targetDoc)
    })
  }
  copyNew()
  const added = new MutationObserver(copyNew)
  added.observe(sourceDoc.head, { childList: true })
  return () => added.disconnect()
}
