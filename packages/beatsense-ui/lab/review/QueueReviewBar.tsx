import React, { useEffect, useState } from 'react'

import { LocalPlayer } from '../player/localPlayer'
import { useSongKeys } from '../player/useSongKeys'
import { fetchAudio, type SongRef } from '../queue/songQueueApi'
import type { LabelAction } from '../recording/labels'
import { formatTime } from '../recording/timeline'

const REFRESH_MS = 50

type QueueReviewBarProps = {
  song: SongRef
  /** Whether the models' results show. */
  revealed: boolean
  onReveal: () => void
  onAdd: (action: LabelAction, songMs: number) => void
  positionMs: number | null
  onPosition: (positionMs: number) => void
  /** The player, once the song is loaded, for the timeline. */
  onPlayer: (player: LocalPlayer | null) => void
  /** Whether the arrow keys skip through the song (with a label selected they nudge it). */
  arrowsSeek: boolean
  onSaveAndClose: () => void
}

/** On the review page of a queue song: its player (Space plays and pauses), the label keys at the playhead, and the models' results. */
export const QueueReviewBar = ({ song, revealed, onReveal, onAdd, positionMs, onPosition, onPlayer, arrowsSeek, onSaveAndClose }: QueueReviewBarProps): React.ReactElement => {
  const [player, setPlayer] = useState<LocalPlayer | null>(null)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const context = new AudioContext()
    // Only to the speakers: nothing listens to it here, so its clock is the context's own.
    const next = new LocalPlayer(context, { speakers: context.destination, analysis: context.destination, onMode: (): void => undefined }, (seconds) => seconds * 1000)
    let current = true
    fetchAudio(song).then(next.load).then(() => {
      if (!current) return
      setError(next.state().error)
      if (!next.state().file) return
      onPlayer(next)
      onPosition(0)
      setPlayer(next)
    }).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
    return (): void => {
      current = false
      onPlayer(null)
      setPlayer(null)
      context.close().catch(() => undefined)
    }
  }, [song, onPosition, onPlayer])

  useEffect(() => {
    if (!player) return undefined
    const timer = window.setInterval(() => {
      setPlaying(player.isPlaying())
      onPosition(player.positionMs())
    }, REFRESH_MS)
    return (): void => window.clearInterval(timer)
  }, [player, onPosition])

  useSongKeys({ player, onAdd, arrowsSeek })

  return (
    <div className='lab-player'>
      <button type='button' className='lab-button' disabled={!player} onClick={(): void => player?.toggle()}>{playing ? 'Pause' : 'Play'} <kbd>Space</kbd></button>
      <span className='lab-player-time'>{player ? formatTime(positionMs ?? 0, true) : 'Loading the song...'}</span>
      {!revealed && (
        <button type='button' className='lab-button' onClick={onReveal} title='Keeps your labels as made by ear, then shows what the live and look-ahead models and the experts marked'>
          Show models &amp; expert
        </button>
      )}
      <button type='button' className='lab-button' onClick={onSaveAndClose}>Save &amp; back to the lab</button>
      <span className='review-hint'>Drag the timeline to scan, arrows step a frame (Shift: 10 s). Keys 1 to 6 add a label at the white line.</span>
      {error && <span className='lab-status-error' role='alert'>{error}</span>}
    </div>
  )
}
