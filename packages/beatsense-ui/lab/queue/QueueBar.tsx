import React from 'react'

import type { LabPhase } from '../labSession'
import { nextUnsaved } from './songQueueApi'
import type { QueueLabels } from './useQueueLabels'
import type { SongQueue } from './useSongQueue'

type QueueBarProps = { queue: SongQueue; labelling: QueueLabels; phase: LabPhase }

/** The song queue's row over the player: which song, how many are saved, on to the review against the models, and the next song. */
export const QueueBar = ({ queue, labelling, phase }: QueueBarProps): React.ReactElement => {
  const { songs, index, id, pick } = queue
  const { save, saving, analysing, edited, undo, canUndo } = labelling
  const saved = songs[index]?.saved ?? false
  const error = queue.error ?? labelling.error

  const handleReview = (): void => {
    // Opened in the click, or the browser would block it as a pop-up; it goes to the song once that is saved.
    const page = window.open('', `review-${id}`)
    save(true).then(() => {
      if (page) page.location.href = new URL(`./review.html?song=${id}`, window.location.href).href
    }).catch(() => page?.close())
  }

  const handleNext = (): void => {
    const move = (): void => {
      const next = nextUnsaved(songs, index)
      if (next >= 0) pick(next)
    }
    if (saved && !edited) move()
    else save(false).then(move).catch(() => undefined)
  }

  return (
    <div className='lab-player'>
      <select
        aria-label='Song'
        value={index}
        disabled={saving}
        onChange={(event): void => {
          // Off the select, or it would take the label keys.
          event.target.blur()
          if (edited && !window.confirm('Your labels on this song are not saved. Leave it anyway?')) return
          pick(Number(event.target.value))
        }}
      >
        {songs.map((song, i) => <option key={song.id} value={i}>{i + 1}. {song.id}{song.saved ? ' (saved)' : ''}</option>)}
      </select>
      <button type='button' className='lab-button' onClick={undo} disabled={!canUndo} title='Take back the last change: a label added, moved or deleted'>
        Undo <kbd>Ctrl Z</kbd>
      </button>
      <button type='button' className='lab-button' disabled={phase !== 'running' || saving} onClick={handleReview} title='Keeps your labels as made by ear, then shows them beside the models and the experts'>
        Review against models
      </button>
      <button type='button' className='lab-button' disabled={phase !== 'running' || saving} onClick={handleNext}>
        {saved && !edited ? 'Next song' : 'Save & next song'}
      </button>
      <span><b>{songs.filter((song) => song.saved).length}</b> of {songs.length} saved</span>
      {saving && analysing && <span role='status'>Saves as soon as beatsense is through the song...</span>}
      {!saving && analysing && <span className='lab-record-last'>beatsense is going through the song in the background</span>}
      {error && <span className='lab-status-error' role='alert'>{error}</span>}
    </div>
  )
}
