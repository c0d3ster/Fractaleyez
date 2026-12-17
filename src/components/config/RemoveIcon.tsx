import React from 'react'

/** The × that takes a layer out of the stack. */
export const RemoveIcon = ({ size = 9 }: { size?: number }): React.ReactElement => (
  <svg viewBox='0 0 10 10' width={size} height={size} aria-hidden='true' fill='none' stroke='currentColor' strokeWidth='1.8' strokeLinecap='round'>
    <path d='M1.5 1.5l7 7M8.5 1.5l-7 7' />
  </svg>
)
