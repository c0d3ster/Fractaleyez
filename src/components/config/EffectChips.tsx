import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { useInfo } from './info/info'
import { EFFECT_KEYS, EffectKey, effectHotkey } from '../../config/effects'
import { HotkeyBadge } from '../common/HotkeyBadge'
import type { MotionEffects } from './useGalaxyMotion'
import { tourTarget } from '../../tour/tourTargets'
import { ghostKey, switchGhost } from '../../utils/ghostStore'
import { useGhost } from './context/useGhost'
import { createPulse, pulsingEffects } from './effectPulse'
import './EffectChips.css'

export type EffectChipsHandle = {
  /** Flashes the chips of the effects that fire on a beat and are on. */
  pulse: () => void
}

type EffectChipsProps = {
  effects: MotionEffects
  labels: Readonly<Record<EffectKey, string>>
  onToggle: (key: EffectKey, enabled: boolean) => void
  /** The kaleidoscope leads the row: it changes the whole picture and is the one effect with an amount (the dial's knob). */
  kaleidoscope: boolean
  kaleidoscopeLabel: string
  kaleidoscopeCount: number
  mode: number
  onModeChange: (mode: number) => void
  onToggleKaleidoscope: () => void
}

// Shown on hover with the effect's name, since the chips replace checkboxes that had nothing but a name to go on.
const DESCRIPTIONS: Readonly<Record<EffectKey, string>> = {
  cyclone: 'Particle layers spin in alternating directions.',
  wobWob: 'On each beat, particles are pushed back, so the scene surges toward and away from you.',
  switcheroo: 'On each beat, every other layer reshapes itself.',
  colorShift: 'On each beat, the colors are re-rolled.',
  glow: 'Bloom swells with the energy of each beat.',
  shockwave: 'A ring bursts out from the center on a loud beat.',
  rgbShift: 'Each beat throws red, green and blue copies of the picture out from it, further the harder the hit. Between beats the picture is untouched.',
}

const KALEIDOSCOPE_DESCRIPTION = 'Mirrors the picture around the center. Drag the dial to choose how many mirrors.'

// The kaleidoscope's modes, in the order of the stored value: each button's icon is a dotted line (or circle) for the mirror axis.
export const KALEIDOSCOPE_MODES: readonly { label: string, description: string, icon: React.ReactElement }[] = [
  { label: 'Radial', description: 'Mirrors around the center in wedges.', icon: <circle cx='12' cy='12' r='8' /> },
  { label: 'Horizontal', description: 'Stacks mirrored strips, each flipped over the last.', icon: <line x1='3' y1='12' x2='21' y2='12' /> },
  { label: 'Vertical', description: 'Puts mirrored strips side by side, each flipped over the last.', icon: <line x1='12' y1='3' x2='12' y2='21' /> },
]

type KaleidoscopeModesProps = {
  mode: number
  onModeChange: (mode: number) => void
  /** Classes added to the group (the mobile Effects tab draws it as a segmented control). */
  className?: string
}

/** The kaleidoscope's Radial / Horizontal / Vertical buttons: above the chips on desktop, beside the dial on mobile. */
export const KaleidoscopeModes = ({ mode, onModeChange, className }: KaleidoscopeModesProps): React.ReactElement => {
  const info = useInfo()
  return (
    <div className={`kaleidoscope-modes${className ? ` ${className}` : ''}`} role='group' aria-label='Kaleidoscope mode'>
      {KALEIDOSCOPE_MODES.map(({ label, description, icon }, index) => (
        <button
          key={label}
          type='button'
          className={`kaleidoscope-mode${mode === index ? ' kaleidoscope-mode--on' : ''}`}
          {...info(`${label}: ${description}`)}
          aria-label={label}
          aria-pressed={mode === index}
          data-kaleidoscope-mode={index}
          onClick={() => onModeChange(index)}
        >
          <svg viewBox='0 0 24 24' aria-hidden='true' fill='none' stroke='currentColor' strokeWidth='2' strokeLinecap='round' strokeDasharray='0.1 4'>
            {icon}
          </svg>
        </button>
      ))}
    </div>
  )
}

/**
 * The Effects as a set of switches, the kaleidoscope first on a row of its own: each lights up when its effect is on,
 * and flashes on a beat when it is acting.
 * Together with the galaxy above them they show what the effects are doing and let you turn them on and off.
 */
export const EffectChips = React.memo(forwardRef<EffectChipsHandle, EffectChipsProps>(({ effects, labels, onToggle, kaleidoscope, kaleidoscopeLabel, kaleidoscopeCount, mode, onModeChange, onToggleKaleidoscope }, ref): React.ReactElement => {
  const info = useInfo()
  // What Auto mode wants the kaleidoscope to be, shown on its chip without changing the stored switch.
  const kaleidoscopeGhost = switchGhost(useGhost(ghostKey('effects', 'kaleidoscope')), kaleidoscope)
  const chips = useRef<Partial<Record<EffectKey, HTMLButtonElement | null>>>({})
  const flash = useRef(createPulse())
  // The flash reads the latest settings from here, so a beat never has to wait for a re-render.
  const latest = useRef(effects)

  useEffect(() => {
    latest.current = effects
  })

  useImperativeHandle(ref, () => ({
    pulse: (): void => {
      pulsingEffects(latest.current, EFFECT_KEYS).forEach((key) => {
        const chip = chips.current[key]
        if (chip) flash.current(chip)
      })
    },
  }), [])

  return (
    <div className='effect-chips-box'>
      <KaleidoscopeModes mode={mode} onModeChange={onModeChange} />
      <div className='effect-chips' role='group' aria-label='Effects' {...tourTarget('effects')}>
        <button
          type='button'
          id='kaleidoscope'
          className={`effect-chip effect-chip--lead${kaleidoscope ? ' effect-chip--on' : ''}${kaleidoscopeGhost ? ` effect-chip--ghost-${kaleidoscopeGhost}` : ''}`}
          {...info(`${kaleidoscopeLabel} (${effectHotkey('kaleidoscope').toUpperCase()}): ${KALEIDOSCOPE_DESCRIPTION}`)}
          aria-pressed={kaleidoscope}
          onClick={onToggleKaleidoscope}
        >
          <HotkeyBadge hotkey={effectHotkey('kaleidoscope')} corner />
          <span className='effect-chip__label'>{kaleidoscopeLabel} · {kaleidoscopeCount}</span>
        </button>
        {EFFECT_KEYS.map((key) => (
          <button
            key={key}
            ref={(element) => { chips.current[key] = element }}
            type='button'
            id={key}
            className={`effect-chip${effects[key] ? ' effect-chip--on' : ''}`}
            {...info(`${labels[key]} (${effectHotkey(key).toUpperCase()}): ${DESCRIPTIONS[key]}`)}
            aria-pressed={effects[key]}
            onClick={() => onToggle(key, !effects[key])}
          >
            <HotkeyBadge hotkey={effectHotkey(key)} corner />
            <span className='effect-chip__label'>{labels[key]}</span>
          </button>
        ))}
      </div>
    </div>
  )
}))
