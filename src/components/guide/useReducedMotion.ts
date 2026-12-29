import { useSyncExternalStore } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'

const subscribe = (listener: () => void): (() => void) => {
  const query = window.matchMedia(QUERY)
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

/** Whether the viewer asks for less motion right now. */
export const isReduced = (): boolean => window.matchMedia(QUERY).matches

/** Whether the viewer asks for less motion, re-rendering when that changes. */
export const useReducedMotion = (): boolean => useSyncExternalStore(subscribe, isReduced, () => false)
