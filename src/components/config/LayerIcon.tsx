import React from 'react'

import type { LayerIconName } from '../../config/layers'

// The layer icons of the design canvas (docs/prd/layer-picker/icons-and-hotkeys.webp): 24px stroke SVGs drawn in currentColor, so
// whoever draws one picks its color (LAYER_CATEGORY_COLORS while the layer is on).

const PATHS: Readonly<Record<LayerIconName, React.ReactElement>> = {
  // A thin Mandelbrot outline, with circles shrinking into the cusp of its body.
  fractal: (
    <>
      <g strokeWidth='1.0'>
        <path d='M17.39 2.59 L18.09 2.83 L18.47 3.46 L18.47 3.91 L18.29 4.31 L18.03 4.56 L17.58 4.75 L18.89 4.91 L20.04 5.34 L20.02 5.06 L20.22 5.02 L20.34 5.22 L20.16 5.38 L20.86 5.79 L21.53 6.35 L21.49 5.86 L21.83 5.58 L22.20 5.63 L22.43 5.91 L22.43 6.23 L22.23 6.49 L22.04 6.57 L21.68 6.50 L22.32 7.30 L22.75 8.24 L23.00 7.98 L23.28 8.13 L23.21 8.46 L22.97 8.52 L22.80 8.40 L22.99 9.54 L23.19 9.42 L23.31 9.62 L23.19 9.74 L22.99 9.62 L22.91 10.32 L23.08 10.30 L23.09 10.42 L22.88 10.45 L22.77 10.77 L22.88 10.91 L22.72 10.91 L22.48 11.36 L22.09 11.77 L21.60 12.00 L22.09 12.23 L22.48 12.64 L22.72 13.09 L22.88 13.09 L22.77 13.20 L22.88 13.55 L23.09 13.58 L23.08 13.70 L22.91 13.68 L22.99 14.38 L23.19 14.26 L23.31 14.46 L23.19 14.58 L22.99 14.46 L22.80 15.60 L23.11 15.48 L23.28 15.63 L23.31 15.82 L23.00 16.02 L22.75 15.76 L22.32 16.70 L21.68 17.50 L22.04 17.43 L22.37 17.66 L22.45 17.98 L22.20 18.37 L21.83 18.42 L21.55 18.22 L21.46 18.06 L21.53 17.65 L20.86 18.21 L20.16 18.62 L20.34 18.78 L20.22 18.98 L20.02 18.94 L20.04 18.66 L18.89 19.09 L17.58 19.25 L18.03 19.44 L18.29 19.69 L18.47 20.09 L18.37 20.84 L18.09 21.17 L17.63 21.38 L17.18 21.38 L16.78 21.20 L16.47 20.86 L16.34 20.46 L16.50 19.74 L16.83 19.41 L17.23 19.25 L16.03 19.12 L14.96 18.77 L14.95 18.97 L14.72 19.04 L14.63 18.86 L14.78 18.69 L13.52 17.99 L13.62 18.25 L13.56 18.49 L13.39 18.66 L13.04 18.69 L12.79 18.46 L12.76 18.17 L12.99 17.89 L13.26 17.86 L12.08 16.66 L12.07 16.86 L11.95 16.95 L11.67 16.86 L11.73 16.55 L11.99 16.54 L11.37 15.63 L10.89 14.59 L10.60 13.60 L10.43 12.25 L10.31 12.88 L10.01 13.50 L9.16 14.35 L9.55 14.42 L9.77 14.75 L9.63 15.19 L9.20 15.32 L9.01 15.24 L8.81 14.96 L8.93 14.47 L8.24 14.74 L7.38 14.79 L6.61 14.60 L6.10 14.34 L5.26 13.47 L4.94 12.72 L4.85 12.12 L4.55 12.57 L4.10 12.68 L3.61 12.37 L3.53 11.81 L3.81 11.43 L4.26 11.32 L4.55 11.43 L4.85 11.88 L4.94 11.28 L5.26 10.53 L6.10 9.66 L6.61 9.40 L7.38 9.21 L8.24 9.26 L8.93 9.53 L8.81 9.04 L9.01 8.76 L9.20 8.68 L9.63 8.81 L9.77 9.25 L9.55 9.58 L9.16 9.65 L10.01 10.50 L10.33 11.20 L10.43 11.75 L10.57 10.53 L10.89 9.41 L11.37 8.37 L11.99 7.46 L11.69 7.41 L11.67 7.14 L11.95 7.05 L12.07 7.14 L12.08 7.34 L13.35 6.13 L13.07 6.14 L12.84 5.99 L12.76 5.83 L12.84 5.46 L13.15 5.29 L13.39 5.34 L13.62 5.67 L13.52 6.01 L14.78 5.31 L14.63 5.14 L14.72 4.96 L14.95 5.03 L14.96 5.23 L16.03 4.88 L17.23 4.75 L16.83 4.59 L16.50 4.26 L16.34 3.54 L16.47 3.14 L16.78 2.80 L17.39 2.59Z' strokeWidth='1.00' />
        <path d='M0.73 12H3.40' />
      </g>
      <circle cx='16.35' cy='12' r='4.80' strokeWidth='0.85' />
      <circle cx='18.08' cy='12' r='3.07' strokeWidth='0.70' />
      <circle cx='19.19' cy='12' r='1.97' strokeWidth='0.57' />
      <circle cx='19.90' cy='12' r='1.26' strokeWidth='0.47' />
      <circle cx='20.35' cy='12' r='0.81' strokeWidth='0.45' />
      <circle cx='20.64' cy='12' r='0.52' strokeWidth='0.45' />
    </>
  ),
  // A dotted Hopalong cross receding toward an empty center.
  orbit: (
    <>
      <circle cx='12' cy='2.5' r='1.5' fill='currentColor' stroke='none' />
      <circle cx='21.5' cy='12' r='1.5' fill='currentColor' stroke='none' />
      <circle cx='12' cy='21.5' r='1.5' fill='currentColor' stroke='none' />
      <circle cx='2.5' cy='12' r='1.5' fill='currentColor' stroke='none' />
      <circle cx='12' cy='6.5' r='1.2' fill='currentColor' stroke='none' />
      <circle cx='17.5' cy='12' r='1.2' fill='currentColor' stroke='none' />
      <circle cx='12' cy='17.5' r='1.2' fill='currentColor' stroke='none' />
      <circle cx='6.5' cy='12' r='1.2' fill='currentColor' stroke='none' />
      <circle cx='16' cy='8' r='1.1' fill='currentColor' stroke='none' />
      <circle cx='16' cy='16' r='1.1' fill='currentColor' stroke='none' />
      <circle cx='8' cy='16' r='1.1' fill='currentColor' stroke='none' />
      <circle cx='8' cy='8' r='1.1' fill='currentColor' stroke='none' />
    </>
  ),
  // A ringed planet.
  space: (
    <>
      <circle cx='12' cy='12' r='5' />
      <path d='M3.5 15.5c2 1.6 9.5-1 14-5s4.5-6 2.5-6.5' />
    </>
  ),
  // Flame, drop, mountain and wind in a +.
  elements: (
    <g strokeWidth='1.15'>
      <path transform='translate(12 4.6)' d='M0 -3.6C2.3 -1.4 3 0.4 3 1.6A3 3 0 0 1 -3 1.6C-3 0.3 -2.2 -0.6 -1.3 -1.4C-1.1 -0.3 -0.5 0.4 0.3 0.6C-0.3 -0.8 -0.4 -2.2 0 -3.6Z' />
      <path transform='translate(19.4 12)' d='M0 -3.6C1.9 -1.2 3 0.3 3 1.6A3 3 0 0 1 -3 1.6C-3 0.3 -1.9 -1.2 0 -3.6Z' />
      <path transform='translate(4.6 12)' d='M-3.6 -1.4H1.2A1.5 1.5 0 1 0 -0.3 -2.9M-3.6 1.4H2.2A1.5 1.5 0 1 1 0.7 2.9' />
      <path transform='translate(12 19.4)' d='M-3.6 3L-0.9 -2.4L0.7 0.6L1.7 -0.9L3.6 3Z' />
    </g>
  ),
  // Bars.
  frequency: <path d='M4 20V13M9 20V7M14 20V4M19 20v-9' />,
  // A play frame.
  video: (
    <>
      <rect x='3' y='6' width='18' height='12' rx='2' />
      <path d='M10 9.5v5l4.5-2.5z' fill='currentColor' />
    </>
  ),
  // A diamond.
  logo: (
    <>
      <path d='M12 3l7 9-7 9-7-9z' />
      <circle cx='12' cy='12' r='2' fill='currentColor' />
    </>
  ),
}

export const LayerIcon = ({ icon, size = 24 }: { icon: LayerIconName; size?: number }): React.ReactElement => (
  <svg width={size} height={size} viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='1.6' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
    {PATHS[icon]}
  </svg>
)
