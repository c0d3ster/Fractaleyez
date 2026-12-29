import React from 'react'

import type { BubblePlace } from './placement'

export type Count = { number: number; total: number }

export type SpeechBubbleProps = {
  /** The step's name ("Fractal"). */
  name: string
  /** Which step it is ("2 of 10"). */
  step?: Count
  /** Which part of the step ("1 of 3"), for a step told in several. */
  beat?: Count
  /** What the eye says. */
  line: string
  /** The main button, for as long as the step offers one. */
  primary?: { label: string; onClick: () => void }
  onSkip: () => void
}

/** What the eye says, with its step and buttons. EyeGuide places it and gives it its tail. */
export const SpeechBubble = ({ name, step, beat, line, primary, onSkip, tail }: SpeechBubbleProps & { tail?: BubblePlace['tail'] }): React.ReactElement => (
  <div className='speech-bubble' role='group' aria-label='Tour guide'>
    {tail && <span className={`speech-bubble__tail speech-bubble__tail--${tail.side}`} style={{ top: tail.y }} aria-hidden='true' />}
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
    <p className='speech-bubble__line' aria-live='polite'>{line}</p>
    <div className='speech-bubble__buttons'>
      <button type='button' className='speech-bubble__skip' onClick={onSkip}>Skip tour</button>
      {primary && <button type='button' className='speech-bubble__primary' onClick={primary.onClick}>{primary.label}</button>}
    </div>
  </div>
)
