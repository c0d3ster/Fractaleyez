// Input types that take typed text; keys pressed in these must stay with the field instead of acting as hotkeys.
const NON_TEXT_INPUT_TYPES = ['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file']

// A focused slider already moves on these keys, so forwarding them would also fire the matching hotkey.
const SLIDER_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']

/** Whether `key` pressed with `element` focused belongs to that element (typing, or moving a slider) rather than to the hotkeys. */
export const isTypingTarget = (element: Element | null, key: string): boolean => {
  if (!element) return false
  if (element.tagName === 'TEXTAREA' || element.tagName === 'SELECT') return true
  if (element.hasAttribute('contenteditable')) return true
  if (element.tagName === 'INPUT' && element.getAttribute('type') === 'range' && SLIDER_KEYS.includes(key)) return true
  return element.tagName === 'INPUT' && !NON_TEXT_INPUT_TYPES.includes(element.getAttribute('type') ?? 'text')
}
