import React, { forwardRef, useId, useImperativeHandle, useRef } from 'react'

import { ALMOND_STROKE, almondPath, EYE_CIRCLES, EYE_INK, EYE_VIEWBOX } from './eyeGeometry'

export type EyeGlyphHandle = {
  /** Draws the almond at `open` (0 to a little over 1). Written straight to the path, so a blink re-renders nothing. */
  setOpen: (open: number) => void
}

/** The eye logo as an SVG that can close, filling its parent. */
export const EyeGlyph = forwardRef<EyeGlyphHandle>((_props, ref): React.ReactElement => {
  // Without the colons React puts in, which some browsers don't take in a url(#...).
  const id = useId().replace(/:/g, '')
  const clipRef = useRef<SVGPathElement>(null)
  const outlineRef = useRef<SVGPathElement>(null)

  // Safari has no CSS transitions for `d`, so the attribute is set from JS on every frame of a blink.
  useImperativeHandle(ref, () => ({
    setOpen: (open) => {
      const path = almondPath(open)
      clipRef.current?.setAttribute('d', path)
      outlineRef.current?.setAttribute('d', path)
    },
  }), [])

  return (
    <svg className='eye-glyph' viewBox={EYE_VIEWBOX} aria-hidden='true'>
      <defs>
        <clipPath id={`${id}-almond`}>
          <path ref={clipRef} d={almondPath(1)} />
        </clipPath>
        {EYE_CIRCLES.map(({ inner, outer }, index) => (
          <radialGradient key={index} id={`${id}-fill-${index}`}>
            <stop offset='0' stopColor={inner} />
            <stop offset='1' stopColor={outer} />
          </radialGradient>
        ))}
      </defs>
      <g clipPath={`url(#${id}-almond)`}>
        {EYE_CIRCLES.map(({ cx, cy, r, ring }, index) => (
          <circle key={index} cx={cx} cy={cy} r={r} fill={`url(#${id}-fill-${index})`} stroke={EYE_INK} strokeWidth={ring} />
        ))}
      </g>
      <path ref={outlineRef} d={almondPath(1)} fill='none' stroke={EYE_INK} strokeWidth={ALMOND_STROKE} strokeLinejoin='round' />
    </svg>
  )
})
EyeGlyph.displayName = 'EyeGlyph'
