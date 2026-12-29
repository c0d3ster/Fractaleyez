import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'

import type { EyePose, EyeSpot } from '../../loader'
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
  /** Closes slowly over `ms` and stays closed until `awaken`. With reduced motion it fades out instead. */
  shut: (ms: number) => void
  /** The eye's middle and width on the page, where it belongs whatever its pose. */
  getSpot: () => EyeSpot
  /** Draws the eye somewhere else, against its own place, without a render; null puts it back. For the hand-off from the loading screen. */
  setPose: (pose: EyePose | null) => void
}

type EyeGuideProps = {
  /** The `data-tour` name of what the eye goes beside, on desktop. On phones it keeps to its place over the dock or the open sheet. */
  target?: string
  /** What it says; the eye is alone without it. */
  bubble?: SpeechBubbleProps
  /** Holds the bubble back: it has its place already, so the eye doesn't move when it fades in. */
  hushed?: boolean
  /** In the middle of the screen, the bubble under the eye, instead of beside a target or over the dock. */
  centered?: boolean
  /** The eye's width in px, when it is not the size it has during the steps. */
  size?: number
}

/** With reduced motion, how long the guide takes to fade in at a new place. */
const HOP_FADE_MS = 300
/** A move this soon after a scroll is the guide following its target, not going somewhere else. */
const SCROLL_FOLLOW_MS = 200

const translate = ({ x, y }: { x: number; y: number }): string => `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`

/** The tour's guide: the eye logo, floating and blinking, with a speech bubble, beside whatever a step points at. */
export const EyeGuide = forwardRef<EyeGuideHandle, EyeGuideProps>(({ target, bubble, hushed = false, centered = false, size }, ref): React.ReactElement => {
  const phone = useMobileShell()
  const reduced = useReducedMotion()
  const width = size ?? (phone ? PHONE_EYE_WIDTH : EYE_WIDTH)
  const height = width * EYE_ASPECT
  const layerRef = useRef<HTMLDivElement>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)
  const floatRef = useRef<HTMLDivElement>(null)
  const poseRef = useRef<HTMLDivElement>(null)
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
  useImperativeHandle(ref, () => ({
    blink: blinker.blink,
    awaken: blinker.awaken,
    shut: blinker.shut,
    getSpot: () => {
      const { left, top, width: spotWidth, height: spotHeight } = floatRef.current?.getBoundingClientRect() ?? new DOMRect()
      return { x: left + spotWidth / 2, y: top + spotHeight / 2, width: spotWidth }
    },
    setPose: (pose) => {
      if (!poseRef.current) return
      const { style } = poseRef.current
      style.transform = pose ? `translate(${pose.x}px, ${pose.y}px) scale(${pose.scale}) perspective(1100px) rotateX(${pose.tiltDeg}deg)` : ''
      style.opacity = pose ? String(pose.opacity) : ''
    },
  }), [blinker])

  const placed = useGuidePlacement({ layerRef, bubbleRef, eye: { width, height }, target, phone, centered, hasBubble: bubble !== undefined })
  const placement = placed?.placement ?? null

  // A bubble that comes later mounts in the corner, so it too glides only once it has been placed.
  const [bubbleGlides, setBubbleGlides] = useState(false)
  const isBubblePlaced = Boolean(placement?.bubble)
  useEffect(() => {
    if (!isBubblePlaced) return undefined
    const request = requestAnimationFrame(() => setBubbleGlides(true))
    return () => {
      cancelAnimationFrame(request)
      setBubbleGlides(false)
    }
  }, [isBubblePlaced])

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
        <div ref={floatRef} className='eye-guide__float'>
          <div ref={poseRef} className='eye-guide__pose'>
            <div ref={lidRef} className='eye-guide__lid'>
              <EyeGlyph ref={glyphRef} />
            </div>
          </div>
        </div>
      </div>
      {bubble && (
        <div
          ref={bubbleRef}
          className={`eye-guide__bubble${bubbleGlides ? ' eye-guide__bubble--glides' : ''}${hushed ? ' eye-guide__bubble--hushed' : ''}`}
          style={{ width: placed?.bubbleWidth, maxHeight: placement?.bubble?.maxHeight, transform: placement?.bubble ? translate(placement.bubble) : undefined }}
        >
          <SpeechBubble {...bubble} hushed={hushed} tail={placement?.bubble?.tail} />
        </div>
      )}
    </div>
  )
})
EyeGuide.displayName = 'EyeGuide'
