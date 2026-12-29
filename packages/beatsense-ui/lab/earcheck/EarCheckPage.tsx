import React, { useCallback, useEffect, useState } from 'react'

import { LabSession } from '../labSession'
import { actionForKey, isUndoKey, type KeyPress } from '../recording/hotkeys'
import { ACTION_KEYS, LABEL_INFO, openSection, SONG_LABEL_KINDS, type Label, type LabelAction, type SongLabelKind } from '../recording/labels'
import { deleteLabel, nudgeLabel } from '../recording/labelEdits'
import { withLabels, type LabSessionFile } from '../recording/sessionFile'
import { formatTime } from '../recording/timeline'
import { fetchAudio, fetchSongs, putSession, type EarCheckSong } from './earCheckApi'
import { addAtSongMs, labelSongMs, passBounds, sectionAt, sectionEndMs } from './passLabels'

// The blind ear check: a list of songs labelled one after another, by ear. Nothing here shows what the analysis hears, and it must stay
// that way: no HUD, strip, BPM or review link. Each song is one pass from start to end with no pause or seek, so the section log is
// what the tracker makes of the song live; the labels are then fixed while listening again, which records nothing.

type Stage = 'closed' | 'loading' | 'ready' | 'listening' | 'fixing' | 'saving' | 'finished'

const REFRESH_MS = 100
const NUDGE_MS = 100
/** How far before a label "Hear" starts. */
const LEAD_IN_MS = 5000

const isSongKind = (action: LabelAction | null): action is SongLabelKind => (SONG_LABEL_KINDS as readonly (LabelAction | null)[]).includes(action)

const keyPressOf = ({ key, ctrlKey, metaKey, altKey, repeat, target }: KeyboardEvent): KeyPress => ({
  key, ctrlKey, metaKey, altKey, repeat,
  targetTag: target instanceof HTMLElement ? target.tagName : undefined,
  targetType: target instanceof HTMLInputElement ? target.type : undefined,
})

/** The next song without a session after `from`, wrapping round; -1 when every song has one. */
const nextUnsaved = (songs: readonly EarCheckSong[], from: number): number => {
  const later = songs.findIndex(({ saved }, i) => i > from && !saved)
  return later >= 0 ? later : songs.findIndex(({ saved }) => !saved)
}

export const EarCheckPage = (): React.ReactElement => {
  const [session] = useState(() => new LabSession())
  const [songs, setSongs] = useState<EarCheckSong[]>([])
  const [index, setIndex] = useState(0)
  const [stage, setStage] = useState<Stage>('closed')
  const [positionMs, setPositionMs] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [labels, setLabels] = useState<readonly Label[]>([])
  const [file, setFile] = useState<LabSessionFile | null>(null)
  const [edited, setEdited] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const song = songs[index]
  const player = session.getPlayer()
  const segments = file?.playback?.segments ?? player?.log.segments() ?? []
  const bounds = file?.playback ? passBounds(file.playback.segments, file.endMs) : null

  const fail = useCallback((err: unknown): void => setError(err instanceof Error ? err.message : String(err)), [])

  useEffect(() => {
    fetchSongs().then((list) => {
      setSongs(list)
      setIndex(Math.max(0, nextUnsaved(list, -1)))
    }).catch(fail)
  }, [fail])

  const openSong = useCallback(async (list: readonly EarCheckSong[], at: number): Promise<void> => {
    const next = list[at]
    const target = session.getPlayer()
    if (!next || !target) return
    setIndex(at)
    setStage('loading')
    setError(null)
    setFile(null)
    setLabels([])
    setEdited(false)
    setPositionMs(0)
    try {
      await target.load(await fetchAudio(next.id))
      const { error: loadError } = target.state()
      if (loadError) throw new Error(loadError)
      setStage('ready')
    } catch (err) {
      fail(err)
    }
  }, [session, fail])

  const begin = async (): Promise<void> => {
    setStage('loading')
    // Straight into the analysis: clean, and the same for every song whatever the room.
    await session.start({ microphone: false })
    const { phase, error: startError } = session.status()
    if (phase !== 'running') {
      setStage('closed')
      setError(startError)
      return
    }
    session.getPlayer()?.setMode('direct')
    await openSong(songs, index)
  }

  const listen = async (): Promise<void> => {
    if (song?.saved && !window.confirm('This song already has a session. Label it again? The old file is moved to the replaced folder.')) return
    setFile(null)
    setLabels([])
    setEdited(false)
    setError(null)
    setStage('loading')
    try {
      await session.recordTrackFresh()
      setStage('listening')
    } catch (err) {
      setStage('ready')
      fail(err)
    }
  }

  /** The pass is over: its session is saved at once, so nothing after it can lose the live result. */
  const finishPass = useCallback((): void => {
    const recorded = session.stopRecording()
    if (!recorded || !song) return
    setFile(recorded)
    setLabels(recorded.labels)
    setStage('fixing')
    putSession(song.id, recorded, true)
      .then(() => setSongs((list) => list.map((entry) => (entry.id === song.id ? { ...entry, saved: true } : entry))))
      .catch((err: unknown) => {
        // Save & next writes it again.
        setEdited(true)
        fail(err)
      })
  }, [session, song, fail])

  const restart = (): void => {
    player?.pause()
    session.stopRecording()
    player?.seek(0)
    setLabels([])
    setPositionMs(0)
    setStage('ready')
  }

  const saveAndNext = async (): Promise<void> => {
    if (!file || !song) return
    player?.pause()
    setStage('saving')
    try {
      if (edited) await putSession(song.id, withLabels(file, labels), false)
      const list = songs.map((entry) => (entry.id === song.id ? { ...entry, saved: true } : entry))
      setSongs(list)
      setEdited(false)
      const next = nextUnsaved(list, index)
      if (next < 0) setStage('finished')
      else await openSong(list, next)
    } catch (err) {
      setStage('fixing')
      fail(err)
    }
  }

  const edit = useCallback((next: readonly Label[]): void => {
    setLabels(next)
    setEdited(true)
  }, [])

  const addLabel = useCallback((kind: SongLabelKind): void => {
    if (stage === 'listening') {
      session.addLabel(kind)
      setLabels([...session.getLabels()])
    } else if (stage === 'fixing' && bounds && player) {
      edit(addAtSongMs(labels, kind, player.positionMs(), bounds))
    }
  }, [stage, session, bounds, player, labels, edit])

  const undo = useCallback((): void => {
    if (stage !== 'listening') return
    session.undoLabel()
    setLabels([...session.getLabels()])
  }, [stage, session])

  useEffect(() => {
    if (stage !== 'listening' && stage !== 'fixing') return undefined
    const timer = window.setInterval(() => {
      setPositionMs(player?.positionMs() ?? 0)
      setPlaying(player?.isPlaying() ?? false)
      if (stage === 'listening' && !player?.isPlaying()) finishPass()
    }, REFRESH_MS)
    return (): void => window.clearInterval(timer)
  }, [stage, player, finishPass])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent): void => {
      const press = keyPressOf(event)
      if (isUndoKey(press)) {
        undo()
        return
      }
      const action = actionForKey(press)
      if (isSongKind(action)) addLabel(action)
    }
    window.addEventListener('keydown', handleKey)
    return (): void => window.removeEventListener('keydown', handleKey)
  }, [addLabel, undo])

  const unsaved = stage === 'listening' || edited
  useEffect(() => {
    if (!unsaved) return undefined
    const handleLeave = (event: BeforeUnloadEvent): void => event.preventDefault()
    window.addEventListener('beforeunload', handleLeave)
    return (): void => window.removeEventListener('beforeunload', handleLeave)
  }, [unsaved])

  const pickSong = (at: number): void => {
    if (edited && !window.confirm('Your label changes on this song are not saved. Leave it anyway?')) return
    openSong(songs, at).catch(fail)
  }

  const labelling = stage === 'listening' || stage === 'fixing'
  const running = stage === 'fixing' && bounds ? sectionAt(labels, bounds.startMs + positionMs) : openSection(labels)
  const durationMs = player?.state().file?.durationMs ?? 0

  return (
    <main className='lab ear-check'>
      <div className='ear-check-row'>
        <h1 className='lab-title'>Ear check</h1>
        <span>{songs.filter(({ saved }) => saved).length} of {songs.length} saved</span>
        {stage !== 'closed' && (
          <select
            aria-label='Song'
            value={index}
            disabled={stage === 'listening' || stage === 'saving' || stage === 'loading'}
            onChange={(event): void => {
              // Off the select, or it would take the label keys.
              event.target.blur()
              pickSong(Number(event.target.value))
            }}
          >
            {songs.map(({ id, saved }, i) => <option key={id} value={i}>{i + 1}. {id}{saved ? ' (saved)' : ''}</option>)}
          </select>
        )}
      </div>
      {error && <p className='lab-status-error' role='alert'>{error}</p>}
      {stage === 'closed' && (
        <button type='button' className='lab-button' disabled={songs.length === 0} onClick={(): void => { begin().catch(fail) }}>Start</button>
      )}
      {stage === 'loading' && !error && <p>Loading...</p>}
      {stage === 'finished' && <p>Every song has a session.</p>}
      {(stage === 'ready' || labelling || stage === 'saving') && song && (
        <>
          <p className='ear-check-time'>{formatTime(positionMs)} / {formatTime(durationMs)}</p>
          <div className='ear-check-row'>
            {stage === 'ready' && <button type='button' className='lab-button' onClick={(): void => { listen().catch(fail) }}>Play and label</button>}
            {stage === 'listening' && <button type='button' className='lab-button' onClick={restart}>Start this song over</button>}
            {stage === 'fixing' && (
              <>
                <button type='button' className='lab-button' onClick={(): void => { if (playing) player?.pause(); else player?.play() }}>{playing ? 'Pause' : 'Play'}</button>
                <input
                  className='lab-player-seek'
                  type='range'
                  min={0}
                  max={Math.round(durationMs)}
                  step={100}
                  value={Math.round(positionMs)}
                  onChange={(event): void => player?.seek(Number(event.target.value))}
                  aria-label='Song position'
                />
                <button type='button' className='lab-button' onClick={(): void => { saveAndNext().catch(fail) }}>Save &amp; next</button>
              </>
            )}
          </div>
          <div className='ear-check-row ear-check-labels' role='group' aria-label='Labels'>
            {SONG_LABEL_KINDS.map((kind) => (
              <button
                key={kind}
                type='button'
                className={`lab-label-button${kind === running ? ' lab-label-active' : ''}`}
                aria-pressed={kind === running}
                style={{ borderColor: LABEL_INFO[kind].color }}
                disabled={!labelling}
                onClick={(): void => addLabel(kind)}
              >
                {LABEL_INFO[kind].name} <kbd>{ACTION_KEYS[kind].toUpperCase()}</kbd>
              </button>
            ))}
            {stage === 'listening' && <button type='button' className='lab-label-button' onClick={undo}>Undo <kbd>⌫</kbd></button>}
          </div>
          <p className='ear-check-hint'>
            {stage === 'fixing'
              ? 'The pass is saved. Listen again and add, move or delete labels if you need to, then Save & next.'
              : 'Press a section as it starts, and its key again when it ends; starting another ends it too. The song plays once, and you can fix the labels after it.'}
          </p>
          <ul className='ear-check-list'>
            {labels.map((label, i) => {
              const songMs = labelSongMs(segments, label) ?? 0
              return (
                <li key={label.id}>
                  <b style={{ color: LABEL_INFO[label.kind].color }}>{LABEL_INFO[label.kind].name}</b>
                  <span>
                    {formatTime(songMs, true)}
                    {bounds && label.kind !== 'sectionEnd' && ` to ${formatTime(songMs + sectionEndMs(labels, i, bounds) - label.t, true)}`}
                  </span>
                  {stage === 'fixing' && bounds && (
                    <>
                      <button type='button' className='lab-label-button' onClick={(): void => { player?.play(Math.max(0, songMs - LEAD_IN_MS)) }}>Hear</button>
                      <button type='button' className='lab-label-button' aria-label='Earlier' onClick={(): void => edit(nudgeLabel(labels, label.id, -NUDGE_MS, bounds))}>-0.1 s</button>
                      <button type='button' className='lab-label-button' aria-label='Later' onClick={(): void => edit(nudgeLabel(labels, label.id, NUDGE_MS, bounds))}>+0.1 s</button>
                      <button type='button' className='lab-label-button' onClick={(): void => edit(deleteLabel(labels, label.id))}>Delete</button>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}
    </main>
  )
}
