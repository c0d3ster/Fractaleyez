type DragLike = Event & { dataTransfer?: { types?: ArrayLike<string> } | null }

const carriesFiles = (event: Event): boolean => {
  const types = (event as DragLike).dataTransfer?.types
  return !!types && Array.from(types).includes('Files')
}

const keepPageOpen = (event: Event): void => {
  if (carriesFiles(event)) event.preventDefault()
}

/**
 * A file dropped where nothing takes it makes the browser open it in place of the app, losing the visuals and unsaved config.
 * Cancelling dragover and drop for drags that carry files stops that; other drags (text, links) are left alone.
 * Returns the cleanup. Call it for the main window and for the pop-out's window.
 */
export const guardFileDrops = (target: EventTarget): (() => void) => {
  target.addEventListener('dragover', keepPageOpen)
  target.addEventListener('drop', keepPageOpen)
  return () => {
    target.removeEventListener('dragover', keepPageOpen)
    target.removeEventListener('drop', keepPageOpen)
  }
}
