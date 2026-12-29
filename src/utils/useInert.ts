import { type RefObject, useLayoutEffect } from 'react'

/** Makes the element inert (no pointer, focus or keys) while `on`. React 18 has no `inert` prop. */
export const useInert = (ref: RefObject<HTMLElement>, on: boolean): void => {
  useLayoutEffect(() => {
    ref.current?.toggleAttribute('inert', on)
  }, [ref, on])
}
