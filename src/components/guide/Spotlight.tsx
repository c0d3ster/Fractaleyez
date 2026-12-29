import React from 'react'

import type { Rect } from './placement'
import './Spotlight.css'

/** Between the control and the outline. */
const PAD_PX = 5
/** Keeps the outline of something at the edge of the screen on it. */
const EDGE_PX = 2

/** The dashed outline around the control a step points at. It takes no input, so the control under it works as always. */
export const Spotlight = ({ left, top, right, bottom }: Rect): React.ReactElement => {
  const x = Math.max(EDGE_PX, left - PAD_PX)
  const y = Math.max(EDGE_PX, top - PAD_PX)
  const width = Math.min(window.innerWidth - EDGE_PX, right + PAD_PX) - x
  const height = Math.min(window.innerHeight - EDGE_PX, bottom + PAD_PX) - y
  return <div className='tour-spotlight' aria-hidden='true' style={{ transform: `translate(${x}px, ${y}px)`, width, height }} />
}
