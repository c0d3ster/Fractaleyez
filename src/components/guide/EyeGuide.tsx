import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'

import { useMobileShell } from '../../utils/useMobileShell'
import { createBlinker } from './blink'
import { EYE_ASPECT } from './eyeGeometry'
import { EyeGlyph, type EyeGlyphHandle } from './EyeGlyph'
import { EYE_WIDTH, isHop, PHONE_EYE_WIDTH, type Placement } from './placement'
import { SpeechBubble, type SpeechBubbleProps } from './SpeechBubble'
import { useGuidePlacement } from './useGuidePlacement'
import { useReducedMotion } from './useReducedMotion'
import './EyeGuide.css'

export type EyeGuideHandle = {
  /** Blinks now, unless it already is. */
  blink: () => void
  /** Opens from closed to wide. */
  awaken: () => void
}

type EyeGuideProps = {
  /** The `data-tour` name of what the eye goes beside, on desktop. On phones it keeps to its place over the dock or the open sheet. */
  target?: string
  /** What it says; the eye is alone without it. */
  bubble?: SpeechBubbleProps
  /** The eye's width in px, when it is not the size it has during the steps. */
  size?: number
}

/** With reduced motion, how long the guide takes to fade in at a new place. */
const HOP_FADE_MS = 300
/** A move this soon after a scroll is the guide following its target, not going somewhere else. */
const SCROLL_FOLLOW_MS = 200

const translate = ({ x, y }: { x: number; y: number }): string => `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`

/** The tour's guide: the eye logo, floating and blinking, with a speech bubble, beside whatever a step points at. */
export const EyeGuide = forwardRef<EyeGuideHandle, EyeGuideProps>(({ target, bubble, size }, ref): React.ReactElement => {
  const phone = useMobileShell()
  const reduced = useReducedMotion()
  const width = size ?? (phone ? PHONE_EYE_WIDTH : EYE_WIDTH)
  const height = width * EYE_ASPECT
  const layerRef = useRef<HTMLDivElement>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)
  const lidRef = useRef<HTMLDivElement>(null)
  const glyphRef = useRef<EyeGlyphHandle>(null)
  const openRef = useRef(1)
  const reducedRef = useRef(reduced)

  // With reduced motion the almond stays open and the eye fades out and in instead.
  const draw = (): void => {
    const open = openRef.current
    glyphRef.current?.setOpen(reducedRef.current ? 1 : open)
    if (lidRef.current) lidRef.current.style.opacity = reducedRef.current ? `${Math.min(1, open)}` : ''
  }
  const [blinker] = useState(() => createBlinker((open) => {
    openRef.current = open
    draw()
  }))
  useLayoutEffect(() => {
    reducedRef.current = reduced
    draw()
  }, [reduced])
  useEffect(() => {
    blinker.start()
    return blinker.stop
  }, [blinker])
  useImperativeHandle(ref, () => ({ blink: blinker.blink, awaken: blinker.awaken }), [blinker])

  const placed = useGuidePlacement({ layerRef, bubbleRef, eye: { width, height }, target, phone, hasBubble: bubble !== undefined })
  const placement = placed?.placement ?? null

  // It appears where it belongs, and glides only from there on.
  const [glides, setGlides] = useState(false)
  const isPlaced = placement !== null
  useEffect(() => {
    if (!isPlaced) return undefined
    const request = requestAnimationFrame(() => setGlides(true))
    return () => cancelAnimationFrame(request)
  }, [isPlaced])

  const scrolledAt = useRef(-Infinity)
  useEffect(() => {
    const onScroll = (): void => {
      scrolledAt.current = performance.now()
    }
    const passive = { capture: true, passive: true }
    document.addEventListener('scroll', onScroll, passive)
    return () => document.removeEventListener('scroll', onScroll, passive)
  }, [])
  const lastPlaced = useRef<{ placement: Placement | null; target?: string }>({ placement: null })
  useLayoutEffect(() => {
    const { placement: last, target: lastTarget } = lastPlaced.current
    lastPlaced.current = { placement, target }
    if (!reduced || !last || !placement || !isHop(last, placement)) return
    // A wheel notch moves the target farther than a hop, and fading then would flicker.
    if (target === lastTarget && performance.now() - scrolledAt.current < SCROLL_FOLLOW_MS) return
    layerRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: HOP_FADE_MS, easing: 'ease-out' })
  }, [placement, reduced])

  return (
    <div ref={layerRef} className={`eye-guide${isPlaced ? ' eye-guide--placed' : ''}${glides ? ' eye-guide--glides' : ''}`} data-eye-guide>
      <div className='eye-guide__eye' style={{ width, height, transform: placement ? translate(placement.eye) : undefined }}>
        <div className='eye-guide__float'>
          <div ref={lidRef} className='eye-guide__lid'>
            <EyeGlyph ref={glyphRef} />
          </div>
        </div>
      </div>
      {bubble && (
        <div
          ref={bubbleRef}
          className='eye-guide__bubble'
          style={{ width: placed?.bubbleWidth, maxHeight: placement?.bubble?.maxHeight, transform: placement?.bubble ? translate(placement.bubble) : undefined }}
        >
          <SpeechBubble {...bubble} tail={placement?.bubble?.tail} />
        </div>
      )}
    </div>
  )
})
EyeGuide.displayName = 'EyeGuide'
