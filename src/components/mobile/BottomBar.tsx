import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'

import { audioAnalysis } from '../../audio'
import { soundHint } from '../../audioanalysis/sound-hint'
import type { AppConfig, LayerKey } from '../../config/configDefaults'
import { LAYER_REGISTRY } from '../../config/layers'
import { shallowEqual } from '../config/context/configStore'
import { useConfigSelector } from '../config/context/useConfigSelector'
import { createPulse, pulsingEffects } from '../config/effectPulse'
import { EFFECT_KEYS, type EffectKey, type MotionEffects } from '../config/useGalaxyMotion'
import { previewLock } from '../presets/previewLock'
import { hintText, MuteIcon } from '../SoundHint'
import { EffectIcon, type EffectIconKey, MenuIcon } from './EffectIcons'
import { createLongPress } from './longPress'
import { openMenu } from './menuBus'
import type { BarState } from './shellChrome'

// The mobile shell's bottom bar (docs/mobile-design/TopC.html): the layer buttons and the menu button on the first row, one
// button per effect on the second. A long-press on a layer button opens that layer's page, on an effect button the Effects tab.

/** In order of importance, not the desktop's hotkey order. */
export const BAR_LAYERS: readonly LayerKey[] = ['fractal', 'orbit', 'logo', 'video']

const SHAKE_MS = 400
/** How long the on/off note above the bar stays after a tap. */
export const TOGGLE_NOTE_MS = 1200

/** The note a tap leaves above the bar, so a new user sees what the button did. */
export const toggleNote = (name: string, on: boolean): string => `${name} ${on ? 'on' : 'off'}`

type LongPressHandlers = Pick<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onContextMenu' | 'onClick'>

/**
 * A bar button's touch handling: a tap runs `onTap`, a long-press runs `onLongPress` instead, and the click that ends a
 * long-press is swallowed, so a long-press never also taps.
 */
const useLongPressButton = (onTap: () => void, onLongPress: () => void): LongPressHandlers => {
  const firedRef = useRef(false)
  const longPressRef = useRef(onLongPress)
  useEffect(() => {
    longPressRef.current = onLongPress
  })

  const longPress = useMemo(() => createLongPress({
    onFire: () => {
      firedRef.current = true
      longPressRef.current()
    },
  }), [])
  useEffect(() => () => longPress.cancel(), [longPress])

  return {
    onPointerDown: (event) => {
      firedRef.current = false
      longPress.down(event.pointerId, { x: event.clientX, y: event.clientY })
    },
    onPointerMove: (event) => longPress.move(event.pointerId, { x: event.clientX, y: event.clientY }),
    onPointerUp: (event) => longPress.up(event.pointerId),
    onPointerCancel: () => longPress.cancel(),
    onContextMenu: (event) => event.preventDefault(),
    onClick: () => {
      // The click that ends a long-press is not a tap.
      if (firedRef.current) {
        firedRef.current = false
        return
      }
      onTap()
    },
  }
}

type LayerButtonProps = { layerKey: LayerKey; onNote: (text: string) => void }

/** A tap toggles the layer like its hotkey; a long-press opens the menu on the layer's page instead. */
const LayerButton = ({ layerKey, onNote }: LayerButtonProps): React.ReactElement => {
  const enabled = useConfigSelector((config) => config.layers.meta[layerKey].enabled.value)
  const [shaking, setShaking] = useState(false)
  const { label, hotkey } = LAYER_REGISTRY[layerKey]

  useEffect(() => {
    if (!shaking) return undefined
    const timer = window.setTimeout(() => setShaking(false), SHAKE_MS)
    return () => window.clearTimeout(timer)
  }, [shaking])

  const toggle = useCallback(() => {
    // A premium preview locks the config, the layer hotkeys included.
    if (previewLock.isLocked()) return
    const next = !window.config.layers.meta[layerKey].enabled.value
    // Refused past the layer cap.
    if (window.setLayerEnabled?.(layerKey, next) === false) {
      setShaking(true)
      onNote(`${label}: layer limit reached`)
      return
    }
    onNote(toggleNote(label, next))
  }, [layerKey, label, onNote])
  const handlers = useLongPressButton(toggle, () => openMenu(layerKey))

  return (
    <button
      type='button'
      className={`mobile-bar__button mobile-bar__layer${enabled ? ' mobile-bar__layer--on' : ''}${shaking ? ' mobile-bar__button--shake' : ''}`}
      aria-label={`${label} layer`}
      aria-pressed={enabled}
      data-layer={layerKey}
      {...handlers}
    >
      {hotkey.toUpperCase()}
    </button>
  )
}

type BarEffects = MotionEffects & { kaleidoscope: boolean }

const selectEffects = (config: AppConfig): BarEffects => ({
  cyclone: config.effects.cyclone.value === true,
  wobWob: config.effects.wobWob.value === true,
  switcheroo: config.effects.switcheroo.value === true,
  colorShift: config.effects.colorShift.value === true,
  shockwave: config.effects.shockwave.value === true,
  glow: config.effects.glow.value === true,
  kaleidoscope: config.effects.kaleidoscope.value === true,
})

const selectEffectNames = (config: AppConfig): Record<EffectIconKey, string> => ({
  cyclone: config.effects.cyclone.name,
  wobWob: config.effects.wobWob.name,
  switcheroo: config.effects.switcheroo.name,
  colorShift: config.effects.colorShift.name,
  shockwave: config.effects.shockwave.name,
  glow: config.effects.glow.name,
  kaleidoscope: config.effects.kaleidoscope.name,
})

/** The kaleidoscope comes first, matching the Effects tab's grid. */
const BAR_EFFECTS: readonly EffectIconKey[] = ['kaleidoscope', ...EFFECT_KEYS]

/** Toggles the effect and returns its new state, or null when the premium preview locks the config. */
const toggleEffect = (key: EffectIconKey): boolean | null => {
  if (previewLock.isLocked()) return null
  const next = !window.config.effects[key].value
  // The same path as the desktop chips (EffectChips' onToggle and the kaleidoscope's own switch): one config item each.
  window.updateConfigItem?.('effects', key, next)
  return next
}

type Note = { text: string; id: number }

/** The on/off note above the bar: the latest tap replaces it, and it clears `TOGGLE_NOTE_MS` after the last one. */
const useToggleNote = (): [Note | null, (text: string) => void] => {
  const [note, setNote] = useState<Note | null>(null)
  useEffect(() => {
    if (!note) return undefined
    const timer = window.setTimeout(() => setNote(null), TOGGLE_NOTE_MS)
    return () => window.clearTimeout(timer)
  }, [note])
  const show = useCallback((text: string) => setNote((last) => ({ text, id: (last?.id ?? 0) + 1 })), [])
  return [note, show]
}

/** Flashes the buttons of the beat-driven effects that are on, on every beat, while `active`. */
const useBeatPulse = (active: boolean, effects: BarEffects, buttons: React.RefObject<Partial<Record<EffectKey, HTMLButtonElement | null>>>): void => {
  const latest = useRef(effects)
  useEffect(() => {
    latest.current = effects
  })
  useEffect(() => {
    if (!active) return undefined
    const flash = createPulse()
    return audioAnalysis.beatMonitor.subscribe(() => {
      pulsingEffects(latest.current, EFFECT_KEYS).forEach((key) => {
        const button = buttons.current?.[key]
        if (button) flash(button)
      })
    })
  }, [active, buttons])
}

type EffectButtonProps = {
  effect: EffectIconKey
  on: boolean
  name: string
  onNote: (text: string) => void
  buttonRef?: (element: HTMLButtonElement | null) => void
}

/** A tap toggles the effect; a long-press opens the menu on the Effects tab instead. */
const EffectButton = ({ effect, on, name, onNote, buttonRef }: EffectButtonProps): React.ReactElement => {
  const handlers = useLongPressButton(() => {
    const next = toggleEffect(effect)
    if (next !== null) onNote(toggleNote(name, next))
  }, () => openMenu('effects'))
  return (
    <button
      ref={buttonRef}
      type='button'
      className={`mobile-bar__button mobile-bar__effect${on ? ' mobile-bar__effect--on' : ''}`}
      aria-label={name}
      aria-pressed={on}
      data-effect={effect}
      {...handlers}
    >
      <EffectIcon effect={effect} />
    </button>
  )
}

/**
 * The mute icon, part of the dock: a round button just above the dock's top-left edge (the on/off note is centered, so it stays left),
 * while the sound hint has shrunk to its icon. It fades with the dock and is not drawn while the dock slides away or a sheet is open
 * (the dock is off then). A press asks for the microphone inside the click (soundHint.press).
 */
const DockMuteButton = (): React.ReactElement | null => {
  const { hint, mode } = useSyncExternalStore(soundHint.subscribe, soundHint.get)
  if (!hint || mode !== 'icon') return null
  const text = hintText(hint, 'Tap')
  return (
    <button type='button' className='mobile-bar__mute' data-sound-hint='icon' aria-label={text} title={text} onClick={soundHint.press}>
      <MuteIcon />
    </button>
  )
}

export const BottomBar = ({ state }: { state: BarState }): React.ReactElement => {
  const effects = useConfigSelector(selectEffects, shallowEqual)
  const names = useConfigSelector(selectEffectNames, shallowEqual)
  const buttons = useRef<Partial<Record<EffectKey, HTMLButtonElement | null>>>({})
  useBeatPulse(state === 'shown', effects, buttons)
  const [note, showNote] = useToggleNote()

  return (
    <div className='mobile-bar' data-mobile-bar={state} aria-hidden={state !== 'shown'}>
      {note && state === 'shown' && <div key={note.id} className='mobile-bar__note' role='status' data-bar-note>{note.text}</div>}
      {(state === 'shown' || state === 'faded') && <DockMuteButton />}
      <div className='mobile-bar__row mobile-bar__row--layers' role='group' aria-label='Layers'>
        {BAR_LAYERS.map((key) => <LayerButton key={key} layerKey={key} onNote={showNote} />)}
        <button type='button' className='mobile-bar__button mobile-bar__menu' aria-label='Open menu' onClick={() => openMenu()}>
          <MenuIcon />
        </button>
      </div>
      <div className='mobile-bar__row' role='group' aria-label='Effects'>
        {BAR_EFFECTS.map((key) => (
          <EffectButton
            key={key}
            effect={key}
            on={effects[key]}
            name={names[key]}
            onNote={showNote}
            buttonRef={key === 'kaleidoscope' ? undefined : (element) => { buttons.current[key] = element }}
          />
        ))}
      </div>
    </div>
  )
}
