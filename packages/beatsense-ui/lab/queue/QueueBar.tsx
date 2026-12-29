import React from 'react'

import type { LabPhase } from '../labSession'
import { nextToDo, type SongStatus } from './songQueueApi'
import type { QueueLabels } from './useQueueLabels'
import type { SongQueue } from './useSongQueue'

const STATUS_TEXT: Record<SongStatus, string> = { new: '', skipped: ' (skipped)', labelled: ' (labelled)', noDrops: ' (no drops)' }

type QueueBarProps = { queue: SongQueue; labelling: QueueLabels; phase: LabPhase }

/** The song queue's row over the player: which song, how many are saved, on to the review against the models, and the next song. */
export const QueueBar = ({ queue, labelling, phase }: QueueBarProps): React.ReactElement => {
  const { lists, list, pickList, songs, index, id, pick } = queue
  const { labels, save, saving, analysing, edited, undo, canUndo } = labelling
  const ready = phase === 'running' && !saving && labelling.ready
  const saved = (songs[index]?.status ?? 'new') !== 'new'
  const error = queue.error ?? labelling.error

  const handleReview = (): void => {
    // Opened in the click, or the browser would block it as a pop-up; it goes to the song once that is saved.
    const page = window.open('', `review-${id}`)
    save({ reveal: true }).then(() => {
      if (page) page.location.href = new URL(`./review.html?${new URLSearchParams({ list: list ?? '', song: id ?? '' }).toString()}`, window.location.href).href
    }).catch(() => page?.close())
  }

  const move = (): void => {
    const next = nextToDo(songs, index)
    if (next >= 0) pick(next)
  }

  // Not past labels changed while the song was being written: those still have to be saved.
  const moveIf = (everything: boolean): void => {
    if (everything) move()
  }

  const handleNext = (): void => {
    if (saved && !edited) move()
    else save().then(moveIf).catch(() => undefined)
  }

  const handleNoDrops = (): void => {
    save({ noDrops: true }).then(moveIf).catch(() => undefined)
  }

  const mayLeave = (): boolean => !edited || window.confirm('Your labels on this song are not saved. Leave it anyway?')

  return (
    <div className='lab-player'>
      <select
        aria-label='Song list'
        value={list}
        disabled={saving}
        onChange={(event): void => {
          event.target.blur()
          if (mayLeave()) pickList(event.target.value)
        }}
      >
        {lists.map((name) => <option key={name}>{name}</option>)}
      </select>
      <select
        aria-label='Song'
        value={index}
        disabled={saving}
        onChange={(event): void => {
          // Off the select, or it would take the label keys.
          event.target.blur()
          if (mayLeave()) pick(Number(event.target.value))
        }}
      >
        {songs.map((song, i) => <option key={song.id} value={i}>{i + 1}. {song.id}{STATUS_TEXT[song.status]}</option>)}
      </select>
      <button type='button' className='lab-button' onClick={undo} disabled={!canUndo} title='Take back the last change: a label added, moved or deleted'>
        Undo <kbd>Ctrl Z</kbd>
      </button>
      <button type='button' className='lab-button' disabled={!ready} onClick={handleReview} title='Keeps your labels as made by ear, then shows them beside the models and the experts'>
        Review against models
      </button>
      <button
        type='button'
        className='lab-button'
        disabled={!ready || labels.some(({ kind }) => kind === 'drop')}
        onClick={handleNoDrops}
        title='Saves that this song has no drops, and goes on to the next one. A drop label added later takes it back.'
      >
        No drops, next song
      </button>
      <button type='button' className='lab-button' disabled={!ready} onClick={handleNext}>
        {saved && !edited ? 'Next song' : 'Save & next song'}
      </button>
      <span><b>{songs.filter(({ done }) => done).length}</b> of {songs.length} done</span>
      {saving && analysing && <span role='status'>Saves as soon as beatsense is through the song...</span>}
      {!saving && analysing && <span className='lab-record-last'>beatsense is going through the song in the background</span>}
      {songs.length === 0 && !error && <span>No songs in this list. Add audio files to its folder and refresh.</span>}
      {error && <span className='lab-status-error' role='alert'>{error}</span>}
    </div>
  )
}
