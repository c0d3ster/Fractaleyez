import React, { useEffect, useId, useRef } from 'react'

import type { BubblePlace } from './placement'

export type Count = { number: number; total: number }

export type SpeechBubbleProps = {
  /** The step's name ("Fractal"). The welcome has none. */
  name?: string
  /** Which step it is ("2 of 10"). */
  step?: Count
  /** Which part of the step ("1 of 3"), for a step told in several. */
  beat?: Count
  /** What the eye says. */
  line: string
  /** A smaller line under it: how to do what it asks. */
  hint?: string
  /** One more small line: where what it points at is. */
  note?: string
  /** The main button, for as long as the step offers one. */
  primary?: { label: string; onClick: () => void; /** Takes the focus when the bubble shows. */ takesFocus?: boolean }
  /** A second button, on a row of its own over the others. */
  secondary?: { label: string; onClick: () => void }
  /** A checkbox over the buttons. */
  option?: { label: string; checked: boolean; onChange: (checked: boolean) => void }
  /** Fields and buttons of its own, under what it says. */
  form?: React.ReactNode
  /** What the way out says, when it isn't "Skip tour". */
  skipLabel?: string
  /** The way out, for as long as there is one. */
  onSkip?: () => void
}

/** What the eye says, with its step and buttons. EyeGuide places it and gives it its tail. */
export const SpeechBubble = ({ name, step, beat, line, hint, note, primary, secondary, option, form, skipLabel = 'Skip tour', onSkip, tail, hushed = false }: SpeechBubbleProps & { tail?: BubblePlace['tail']; hushed?: boolean }): React.ReactElement => {
  const lineId = useId()
  const primaryRef = useRef<HTMLButtonElement>(null)
  const takesFocus = !hushed && primary?.takesFocus === true
  useEffect(() => {
    if (takesFocus) primaryRef.current?.focus({ preventScroll: true })
  }, [takesFocus])
  return (
    <div className='speech-bubble' role='group' aria-label='Tour guide'>
      {tail && <span className={`speech-bubble__tail speech-bubble__tail--${tail.side}`} style={tail.side === 'top' ? undefined : { top: tail.y }} aria-hidden='true' />}
      {name && (
        <div className='speech-bubble__head'>
          <span className='speech-bubble__name'>{name}</span>
          {step && <span className='speech-bubble__count'>{step.number} of {step.total}</span>}
          {beat && (
            <span className='speech-bubble__beat'>
              <span className='speech-bubble__dots' aria-hidden='true'>
                {Array.from({ length: beat.total }, (_, index) => (
                  <span key={index} className={`speech-bubble__dot${index === beat.number - 1 ? ' speech-bubble__dot--on' : ''}`} />
                ))}
              </span>
              {beat.number} of {beat.total}
            </span>
          )}
        </div>
      )}
      <p id={lineId} className='speech-bubble__line' aria-live='polite'>{line}</p>
      {hint && <p className='speech-bubble__hint' aria-live='polite'>{hint}</p>}
      {note && <p className='speech-bubble__hint speech-bubble__note'>{note}</p>}
      {secondary && <button type='button' className='speech-bubble__secondary' onClick={secondary.onClick}>{secondary.label}</button>}
      {option && (
        <label className='speech-bubble__option'>
          <input type='checkbox' checked={option.checked} onChange={(event) => option.onChange(event.target.checked)} />
          {option.label}
        </label>
      )}
      {form}
      {(onSkip || primary) && (
        <div className='speech-bubble__buttons'>
          {onSkip && <button type='button' className='speech-bubble__skip' onClick={onSkip}>{skipLabel}</button>}
          {primary && <button ref={primaryRef} type='button' className='speech-bubble__primary' aria-describedby={takesFocus ? lineId : undefined} onClick={primary.onClick}>{primary.label}</button>}
        </div>
      )}
    </div>
  )
}
