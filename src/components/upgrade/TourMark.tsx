import React from 'react'
import './TourMark.css'

/** The third eye on an option the first tour opens, where its lock's outline would be. Its parent needs a position. */
export const TourMark = (): React.ReactElement => (
  <svg className='tour-mark' viewBox='0 0 24 24' role='img' aria-label='Open during the tour'>
    <path d='M1.5 12Q12 1 22.5 12Q12 23 1.5 12Z' fill='none' stroke='currentColor' strokeWidth='2.4' strokeLinejoin='round' />
    <circle cx='12' cy='12' r='3.8' fill='currentColor' />
  </svg>
)
