import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import classNames from 'classnames'
import './LogoPad.css'

import { connectConfigActions, ConfigContextValue } from './context/ConfigProvider'
import { useConfigSelector } from './context/useConfigSelector'
import { AppConfig } from '../../config/configDefaults'
import { logoConfig } from '../../config/logo.config'
import { ImageShape, loadImageShape, SQUARE_SHAPE } from '../../utils/opaqueBounds'
import { getResolvedSpriteUrl } from '../../utils/spriteCache'
import { loadZoomFocus } from '../../utils/zoomFocus'
import { TAP_SLOP_PX } from '../../input/touchGestures'
import { logoFollows } from '../../visualization/layers/plan'
import { canFindPeople, peopleRegions } from '../../visualization/person-mask'
import { FOCUS_DOT_MAX_PX, FOCUS_DOT_MIN_PX, focusDotFraction, focusSpot, frameRect, heldAction, hitTest, LogoPadState, LogoPadTarget, moveFocus, moveLogo, PadSize } from './logoPadGeometry'
import { Pad, PadPoint, screenAspectRatio } from './Pad'

type LogoPadProps = {
  updateConfigItem: ConfigContextValue['updateConfigItem']
  resetConfigItem: ConfigContextValue['resetConfigItem']
}

// What a press holds. `start` is where it landed, in pixels of the pad. `follows` is whether the logo was following someone then (the
// Third eye): such a press writes no position until it has turned the Third eye off, which sets `released` (heldAction).
type Grab = { target: LogoPadTarget, offset: { x: number, y: number }, start: { x: number, y: number }, follows: boolean, released: boolean }

const NO_GRAB: Grab = { target: 'empty', offset: { x: 0, y: 0 }, start: { x: 0, y: 0 }, follows: false, released: false }

// The first press of a double-click already moves the logo (or the dot) to the pointer, so by the time the double-click
// lands it is always over what it just moved. The reset goes by what the first press hit, and a press within this long
// of that one is the second half of the same double-click.
const DOUBLE_CLICK_MS = 500

// What the pad says while the logo is the Third eye's to place. The label is on the pad itself, so it shows on a phone too, where no
// tooltip does.
const FOLLOWING_LABEL = 'Following a person'
const FOLLOWING_HINT = 'The logo is following a person (Third eye in the Video layer\'s People tab), so it is not where it is stored: the faint shape is. Drag here or on the visual to turn Third eye off and move the logo.'

const toPercent = (fraction: number): string => `${fraction * 100}%`
// Without the leading zero (.50, not 0.50), so the X, Y and Zoom readouts fit on one line.
const format = (value: number): string => value.toFixed(2).replace(/^0\./, '.')

const selectClips = (config: AppConfig): AppConfig['video']['clips'] => config.video.clips
const selectLogo = (config: AppConfig): AppConfig['logo'] => config.logo
// Whether the look has the logo follow someone. Whether anyone can be found is not in the config (canFindPeople).
const selectFollows = ({ layers, people, video }: AppConfig): boolean => logoFollows(layers, people, video.clips, { canFind: true })

const stateOf = (logo: AppConfig['logo'], { bounds, aspect }: ImageShape): LogoPadState => ({
  x: logo.positionX.value,
  y: logo.positionY.value,
  focusX: logo.focusX.value,
  focusY: logo.focusY.value,
  size: logoConfig.baseHeightFraction * logo.size.value,
  aspect,
  bounds,
})

const sizeOf = ({ width, height }: PadPoint): PadSize => ({ width, height })

/**
 * Places the logo on the screen and, with Zoom on, picks the point of the image the zoom dives into. The big square
 * is the logo at its Size, the small dot inside it is the zoom point; drag the dot to move the zoom point, drag the
 * square (or empty pad) to move the logo. Double-click the dot, the square, or empty pad to reset the zoom point, the
 * position, or both. While the logo follows someone (the Third eye) the pad says so and shows where the logo is stored: a click then
 * moves nothing, and a drag turns the Third eye off and moves the logo from that spot.
 */
const LogoPadInner = ({ updateConfigItem, resetConfigItem }: LogoPadProps): React.ReactElement => {
  const logo = useConfigSelector(selectLogo)
  const wantsFollow = useConfigSelector(selectFollows)
  const clips = useConfigSelector(selectClips)
  const canFind = useSyncExternalStore(peopleRegions.subscribe, () => canFindPeople(clips))
  const follows = wantsFollow && canFind
  const grab = useRef<Grab>(NO_GRAB)
  const firstPress = useRef<{ at: number, target: LogoPadTarget }>({ at: 0, target: 'empty' })
  const aspectRatio = screenAspectRatio()
  // The image frame can have see-through margins, so the box drawn is the part you actually see on screen.
  const [shape, setShape] = useState<ImageShape>(SQUARE_SHAPE)
  const [sprite = ''] = logo.sprite.value
  useEffect(() => {
    let current = true
    setShape(SQUARE_SHAPE)
    if (sprite) void loadImageShape(getResolvedSpriteUrl(sprite)).then((loaded) => { if (current) setShape(loaded) })
    return () => { current = false }
  }, [sprite])
  const state = stateOf(logo, shape)
  const zoomOn = logo.type.value === 'zoom'

  const setValues = useCallback((values: Record<string, number>): void => {
    Object.entries(values).forEach(([item, value]) => updateConfigItem('logo', item, String(value)))
  }, [updateConfigItem])

  const handlePick = useCallback((point: PadPoint, phase: 'start' | 'move'): void => {
    const pad = sizeOf(point)
    if (phase === 'start') {
      const hit = hitTest(point, state, pad, zoomOn)
      const now = performance.now()
      if (now - firstPress.current.at > DOUBLE_CLICK_MS) firstPress.current = { at: now, target: hit }
      const anchor = hit === 'focus' ? focusSpot(state, pad) : { x: state.x, y: state.y }
      // A press on the logo or the dot keeps what was grabbed under the pointer; a press on empty pad snaps the logo's center to it.
      grab.current = {
        target: hit,
        offset: hit === 'empty' ? { x: 0, y: 0 } : { x: anchor.x - point.x, y: anchor.y - point.y },
        start: { x: point.x * point.width, y: point.y * point.height },
        // The zoom point is the image's own, so it moves as ever.
        follows: follows && hit !== 'focus',
        released: false,
      }
    }
    const { target, offset, start } = grab.current
    if (target === 'focus') {
      const focus = moveFocus(point, offset, state, pad)
      setValues({ focusX: focus.x, focusY: focus.y })
      return
    }
    const action = heldAction(grab.current, Math.hypot(point.x * point.width - start.x, point.y * point.height - start.y), TAP_SLOP_PX)
    if (action === 'release') {
      grab.current.released = true
      updateConfigItem('people', 'thirdEye', false)
    }
    if (action === 'none') return
    const position = moveLogo(point, offset)
    setValues({ positionX: position.x, positionY: position.y })
  }, [state, zoomOn, follows, setValues, updateConfigItem])

  const resetItems = useCallback((items: readonly string[]): void => {
    items.forEach((item) => resetConfigItem('logo', item))
  }, [resetConfigItem])

  // The zoom point goes back to what the image itself suggests, not to the middle of the frame.
  const handleReset = useCallback((): void => {
    const { target } = firstPress.current
    if (target !== 'focus') resetItems(['positionX', 'positionY'])
    if (target === 'logo' || !sprite) return
    void loadZoomFocus(getResolvedSpriteUrl(sprite)).then(({ x, y }) => setValues({ focusX: x, focusY: y }))
  }, [resetItems, setValues, sprite])

  const padSize: PadSize = { width: aspectRatio, height: 1 } // only the ratio matters for where things sit
  const frame = frameRect(state, padSize)
  const spriteUrl = sprite ? getResolvedSpriteUrl(sprite) : ''
  const silhouette = spriteUrl ? { maskImage: `url("${spriteUrl}")`, WebkitMaskImage: `url("${spriteUrl}")` } : undefined
  const dot = focusSpot(state, padSize)
  // Sized by CSS as a share of the pad's width, so it needs no measuring; the same share and limits decide how close a press must be to grab it.
  const focusDotWidth = `clamp(${FOCUS_DOT_MIN_PX}px, ${toPercent(focusDotFraction(state, padSize))}, ${FOCUS_DOT_MAX_PX}px)`
  const readouts = [`X ${format(state.x)}`, `Y ${format(state.y)}`, ...(zoomOn ? [`Zoom ${format(state.focusX)}, ${format(state.focusY)}`] : [])]

  return (
    <Pad
      label='Logo Position'
      aspectRatio={aspectRatio}
      onPick={handlePick}
      onReset={handleReset}
      readouts={readouts}
      hint={follows ? FOLLOWING_HINT : zoomOn
        ? 'Drag the logo to move it, or the dot to aim the zoom. Double-click either to reset it, or empty space to reset both.'
        : 'Drag to move the logo, here or on the visual itself. Double-click to put it back in the center.'}
    >
      <div className='logo-pad-crosshair logo-pad-crosshair--h' />
      <div className='logo-pad-crosshair logo-pad-crosshair--v' />
      <div className={classNames('logo-pad-shape', { 'logo-pad-shape--stored': follows })} style={{ left: toPercent(frame.left), top: toPercent(frame.top), width: toPercent(frame.width), height: toPercent(frame.height) }}>
        <div className='logo-pad-shape-fill' style={silhouette} />
      </div>
      {zoomOn ? <div className='logo-pad-focus' style={{ left: toPercent(dot.x), top: toPercent(dot.y), width: focusDotWidth }} /> : null}
      {follows ? <div className='logo-pad-following' data-logo-following>{FOLLOWING_LABEL}</div> : null}
    </Pad>
  )
}

/** The pad for the logo's position on the screen and, with Zoom on, the zoom point in the image. */
export const LogoPad = connectConfigActions(LogoPadInner)
