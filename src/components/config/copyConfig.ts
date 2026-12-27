import { logoHeading, userHeading } from '../../config/heading'
import { toStoredConfig } from '../../config/storedConfig'
import { isTypingTarget } from '../../utils/typingTarget'
import { previewLock } from '../presets/previewLock'

const listeners = new Set<() => void>()

/** Calls `listener` each time the config lands on the clipboard. Returns the unsubscribe. */
export const onConfigCopied = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Logs the current config as slim preset JSON (what a saved preset stores) and copies it to the clipboard. `ownerDocument` is the document
 * the user is in: a browser refuses a clipboard write from a window without focus, so the pop-out has to use its own clipboard.
 */
export const copyConfig = (ownerDocument: Document): void => {
  const json = JSON.stringify(toStoredConfig(window.config, window.getVirtualCameraPosition?.(), userHeading.angle, logoHeading.angle))
  console.info(json)
  ownerDocument.defaultView?.navigator.clipboard?.writeText(json)
    .then(() => listeners.forEach((listener) => listener()))
    .catch((error: unknown) => console.warn('The config was logged but could not be copied', error))
}

type CopyKeyPress = Pick<KeyboardEvent, 'key' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>

/** Ctrl+C, or Cmd+C on a Mac. Not Ctrl+Shift+C, which opens the browser's inspector. */
export const isCopyShortcut = ({ key, repeat, ctrlKey, metaKey, altKey, shiftKey }: CopyKeyPress): boolean =>
  key.toLowerCase() === 'c' && ctrlKey !== metaKey && !altKey && !shiftKey && !repeat

/** Copies the config on Ctrl+C in `target` (the page or the pop-out), leaving selected text and text fields to the browser's own copy. */
export const watchCopyShortcut = (target: Document): (() => void) => {
  const handleKeyDown = (event: KeyboardEvent): void => {
    if (!isCopyShortcut(event) || previewLock.isLocked()) return
    if (isTypingTarget(target.activeElement, event.key) || target.getSelection()?.type === 'Range') return
    event.preventDefault()
    copyConfig(target)
  }
  target.addEventListener('keydown', handleKeyDown)
  return () => target.removeEventListener('keydown', handleKeyDown)
}
