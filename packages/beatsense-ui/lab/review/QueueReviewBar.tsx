import React, { useCallback, useEffect, useState } from 'react'

import { LocalPlayer } from '../player/localPlayer'
import { fetchAudio } from '../queue/songQueueApi'
import { actionForKey, isTyping } from '../recording/hotkeys'
import type { LabelAction } from '../recording/labels'
import { formatTime } from '../recording/timeline'

const REFRESH_MS = 50

type QueueReviewBarProps = {
  id: string
  /** Whether the models' results show. */
  revealed: boolean
  onReveal: () => void
  onAdd: (action: LabelAction) => void
  positionMs: number | null
  onPosition: (positionMs: number) => void
  /** Set to the player's seek while there is one. */
  seekRef: React.MutableRefObject<((t: number) => void) | null>
}

/** On the review page of a queue song: its player (Space plays and pauses), the label keys at the playhead, and the models' results. */
export const QueueReviewBar = ({ id, revealed, onReveal, onAdd, positionMs, onPosition, seekRef }: QueueReviewBarProps): React.ReactElement => {
  const [player, setPlayer] = useState<LocalPlayer | null>(null)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const context = new AudioContext()
    // Only to the speakers: nothing listens to it here, so its clock is the context's own.
    const next = new LocalPlayer(context, { speakers: context.destination, analysis: context.destination, onMode: (): void => undefined }, (seconds) => seconds * 1000)
    let current = true
    fetchAudio(id).then(next.load).then(() => {
      if (!current) return
      setError(next.state().error)
      if (!next.state().file) return
      seekRef.current = next.seek
      onPosition(0)
      setPlayer(next)
    }).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
    return (): void => {
      current = false
      seekRef.current = null
      setPlayer(null)
      context.close().catch(() => undefined)
    }
  }, [id, onPosition, seekRef])

  useEffect(() => {
    if (!player) return undefined
    const timer = window.setInterval(() => {
      setPlaying(player.isPlaying())
      onPosition(player.positionMs())
    }, REFRESH_MS)
    return (): void => window.clearInterval(timer)
  }, [player, onPosition])

  const toggle = useCallback((): void => {
    if (!player) return
    if (player.isPlaying()) player.pause()
    else player.resumeAndPlay()
  }, [player])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent): void => {
      const { key, ctrlKey, metaKey, altKey, repeat, target } = event
      const press = {
        key, ctrlKey, metaKey, altKey, repeat,
        targetTag: target instanceof HTMLElement ? target.tagName : undefined,
        targetType: target instanceof HTMLInputElement ? target.type : undefined,
      }
      if (key === ' ' && !isTyping(press)) {
        event.preventDefault()
        if (!repeat) toggle()
        return
      }
      const action = actionForKey(press)
      if (action) onAdd(action)
    }
    window.addEventListener('keydown', handleKey)
    return (): void => window.removeEventListener('keydown', handleKey)
  }, [toggle, onAdd])

  return (
    <div className='lab-player'>
      <button type='button' className='lab-button' disabled={!player} onClick={toggle}>{playing ? 'Pause' : 'Play'} <kbd>Space</kbd></button>
      <span className='lab-player-time'>{player ? formatTime(positionMs ?? 0, true) : 'Loading the song...'}</span>
      {!revealed && (
        <button type='button' className='lab-button' onClick={onReveal} title='Keeps your labels as made by ear, then shows what the live and look-ahead models and the experts marked'>
          Show live, lookahead &amp; expert
        </button>
      )}
      <span className='review-hint'>Click the timeline to seek. The label keys (1 to 6) add a label at the white line.</span>
      {error && <span className='lab-status-error' role='alert'>{error}</span>}
    </div>
  )
}
