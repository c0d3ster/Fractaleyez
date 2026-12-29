import React, { useEffect, useRef } from 'react'

import type { LabPhase } from '../labSession'
import type { LabSessionFile } from '../recording/sessionFile'
import type { RecordingControls } from '../useRecording'
import { nextUnsaved, type QueueSong } from './songQueueApi'
import type { SongQueue } from './useSongQueue'

type QueueBarProps = {
  songs: readonly QueueSong[]
  queue: Omit<SongQueue, 'songs'>
  recording: RecordingControls
  phase: LabPhase
}

/** The song queue's row over the player: which song, how many are saved, and Next song. A stopped recording is saved by itself. */
export const QueueBar = ({ songs, queue, recording, phase }: QueueBarProps): React.ReactElement => {
  const { index, error, pick, save } = queue
  const { status: { file }, recording: isRecording, toggle } = recording
  const savedRef = useRef<LabSessionFile | null>(null)
  // Next song while recording: move on once the stopped session is saved.
  const moveOnRef = useRef(false)

  useEffect(() => {
    if (!file || savedRef.current === file) return
    savedRef.current = file
    const moveOn = moveOnRef.current
    moveOnRef.current = false
    save(file).then(() => {
      const next = nextUnsaved(songs, index)
      if (moveOn && next >= 0) pick(next)
    }).catch(() => undefined)
  }, [file, save, songs, index, pick])

  const handleNext = (): void => {
    if (isRecording) {
      moveOnRef.current = true
      toggle()
      return
    }
    const next = nextUnsaved(songs, index)
    if (next >= 0) pick(next)
  }

  return (
    <div className='lab-player'>
      <select
        aria-label='Song'
        value={index}
        disabled={isRecording}
        onChange={(event): void => {
          // Off the select, or it would take the label keys.
          event.target.blur()
          pick(Number(event.target.value))
        }}
      >
        {songs.map(({ id, saved }, i) => <option key={id} value={i}>{i + 1}. {id}{saved ? ' (saved)' : ''}</option>)}
      </select>
      <button type='button' className='lab-button' disabled={phase !== 'running'} onClick={handleNext}>{isRecording ? 'Save & next song' : 'Next song'}</button>
      <span><b>{songs.filter(({ saved }) => saved).length}</b> of {songs.length} saved</span>
      {error && <span className='lab-status-error' role='alert'>{error}</span>}
    </div>
  )
}
