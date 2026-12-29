import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ONSET_BANDS } from 'beatsense'

import { downloadJson } from '../download'
import { openQueueSong } from '../queue/openQueueSong'
import type { LocalPlayer } from '../player/localPlayer'
import { fetchResults, putSession, type SongRef, type SongResults } from '../queue/songQueueApi'
import { isTyping, isUndoShortcut } from '../recording/hotkeys'
import { deleteLabel, moveLabel, nudgeLabel, nudgeStepMs, type TimeBounds } from '../recording/labelEdits'
import { LABEL_INFO, LABEL_KINDS, labelKindFor, sortLabels, type Label, type LabelAction } from '../recording/labels'
import { AGREE_MS, agreementByKind, groupLabels } from '../recording/mergeLabels'
import { checkSession, editedFileName, parseJson, serializeSessionFile, type LabSessionFile } from '../recording/sessionFile'
import {
  addPass, fromViewId, labelBounds, parseLabFile, passOrigin, passSlices, placePass, removePass, serializeSongFile, setPassLabels, setPassOffset,
  songBounds, songFileName, songFrames, songLabels, songOrigin, type LabSongFile, type SongLabel, type SongPass,
} from '../recording/songFile'
import { labelMarks, runMarks } from '../recording/songMarks'
import { beatMarks, formatTime, levelPeaks, panView, sectionRuns, type View } from '../recording/timeline'
import { UndoHistory } from '../recording/undoHistory'
import type { TimelineData } from './drawTimeline'
import { QueueReviewBar } from './QueueReviewBar'
import { SOURCE_NAMES, SourceTable, type Source, type SourceKey } from './SourceTable'
import { PassList } from './PassList'
import { SessionTimeline } from './SessionTimeline'

// One frame at the capture hop (60 a second): the arrow keys' nudge. With Shift, 100 ms.

// A song of the lab's queue, opened by its id and saved back to its place, without the model's lanes (it is labelled by ear).
const readQueueSong = (): SongRef | null => {
  const params = new URLSearchParams(window.location.search)
  const [list, id] = [params.get('list'), params.get('song')]
  return list !== null && id !== null ? { list, id } : null
}

const QUEUE_SONG = readQueueSong()

const DISCARD_EDITS_TEXT = 'The labels have edits that are not exported. Opening another file drops them. Open it anyway?'

/** The model's timelines from the reference pass (the first), on song time. */
const timelineData = (first: SongPass): TimelineData => {
  const { frames, drumHits } = songFrames(first)
  // A loop, not Math.min(...list): an hour is 216000 frames, more arguments than a call takes.
  let min = Infinity
  let max = -Infinity
  frames.forEach(({ bpm }) => {
    if (bpm === null) return
    min = Math.min(min, bpm)
    max = Math.max(max, bpm)
  })
  if (min > max) {
    min = 60
    max = 180
  }
  return {
    originMs: passOrigin(first),
    frames,
    runs: sectionRuns(frames, frames[frames.length - 1]?.t ?? 0),
    beats: beatMarks(frames),
    drumHits,
    levelPeaks: levelPeaks(frames, ONSET_BANDS.length),
    bpmRange: { min: Math.floor(min - 2), max: Math.ceil(max + 2) },
  }
}

const alignedPass = (song: LabSongFile, session: LabSessionFile, name: string): LabSongFile =>
  addPass(song, { name, ...placePass(song.passes[0]!, session), session })

const allPasses = (song: LabSongFile): Set<number> => new Set(song.passes.map((_, i) => i))

/**
 * The review page: open a session or a song, add more passes over the same song (each aligned to the first by its onsets), see every
 * pass's labels on the song's timeline over the first pass's model output, move or delete labels, and export.
 */
export const ReviewPage = (): React.ReactElement => {
  const [song, setSong] = useState<LabSongFile | null>(null)
  /** The queue song on the page, until another file is opened. */
  const [queueSong, setQueueSong] = useState(QUEUE_SONG)
  /** The file it came from, and whether that was a session (a song of one pass from a session exports as a session again). */
  const [source, setSource] = useState<{ name: string; session: boolean } | null>(null)
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set())
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [plotWidth, setPlotWidth] = useState(1)
  const [view, setView] = useState<View>({ startMs: 0, endMs: 1 })
  const [error, setError] = useState<string | null>(null)
  const [edited, setEdited] = useState(false)
  const [results, setResults] = useState<SongResults | null>(null)
  const [hidden, setHidden] = useState<ReadonlySet<SourceKey>>(new Set())
  const [playheadMs, setPlayheadMs] = useState<number | null>(null)
  /** Whether beatsense is still working through a new queue song. */
  const [analysing, setAnalysing] = useState(false)
  /** Whether a save waits for that. */
  const [waiting, setWaiting] = useState(false)
  const [player, setPlayer] = useState<LocalPlayer | null>(null)
  const analysisRef = useRef<Promise<void> | null>(null)

  const reference = song?.passes[0]?.session ?? null
  // The model's lanes come from the first pass alone, so they are worked out again only when it changes (not on every label edit).
  const firstPass = song?.passes[0] ?? null
  // A queue song shows the models' results only once its labels by ear are kept (see handleReveal).
  const revealed = firstPass?.session.earLabels !== undefined
  const data = useMemo(() => {
    if (!firstPass) return null
    return timelineData(firstPass)
  }, [firstPass])
  const bounds = useMemo(() => (song ? songBounds(song) : { startMs: 0, endMs: 1 }), [song])
  const labels = useMemo(() => (song ? songLabels(song, shown) : []), [song, shown])
  // Yours alone until the models' results may show: the sources take the place of the model's lanes for a queue song.
  const sources = useMemo((): Source[] => {
    const yours: Source = { key: 'yours', marks: labelMarks(labels, bounds.endMs) }
    if (!revealed || !data) return [yours]
    return [
      yours,
      { key: 'live', marks: runMarks(data.runs) },
      ...(results?.realtime ? [{ key: 'realtime', marks: results.realtime } as const] : []),
      ...(results?.lookahead ? [{ key: 'lookahead', marks: results.lookahead } as const] : []),
      ...(results?.expert ? [{ key: 'expert', marks: results.expert } as const] : []),
    ]
  }, [labels, bounds, revealed, data, results])
  const shownData = useMemo(() => {
    if (!data || queueSong === null) return data
    return { ...data, sources: sources.filter(({ key }) => !hidden.has(key)).map(({ key, marks }) => ({ name: SOURCE_NAMES[key], marks })) }
  }, [data, sources, hidden])
  const groups = useMemo(() => groupLabels(labels), [labels])
  const agreement = useMemo(() => agreementByKind(groups, labels), [groups, labels])
  const multiPass = (song?.passes.length ?? 0) > 1

  // The song as last set, for a file read that finishes later: a pass is added to the newest song, not to the one when its read began.
  const songRef = useRef<LabSongFile | null>(null)
  // The labels of a pass before each edit.
  const [history] = useState(() => new UndoHistory<{ passIndex: number; labels: Label[] }>())
  // Set once saved and on the way to the next song, so leaving does not ask about edits.
  const leavingRef = useRef(false)
  // Counts opens: a read that finishes after a newer open began is dropped, so an older file never replaces a newer one (nor is a pass
  // added to the song that replaced the one it was dropped on).
  const openCount = useRef(0)

  const update = useCallback((next: LabSongFile): void => {
    songRef.current = next
    setSong(next)
    setEdited(true)
  }, [])

  const open = useCallback(async (picked: File, ofQueue: boolean = false): Promise<void> => {
    if (edited && !window.confirm(DISCARD_EDITS_TEXT)) return
    const request = ++openCount.current
    try {
      const text = await picked.text()
      if (request !== openCount.current) return
      const next = parseLabFile(text, picked.name)
      const { startMs, endMs } = songBounds(next)
      history.clear()
      if (!ofQueue) {
        setQueueSong(null)
        analysisRef.current = null
        setAnalysing(false)
      }
      songRef.current = next
      setSong(next)
      setSource({ name: picked.name, session: next.passes.length === 1 && !/\.song\.json$/i.test(picked.name) })
      setShown(allPasses(next))
      setSelectedId(null)
      setView({ startMs, endMs: Math.max(endMs, startMs + 1) })
      setEdited(false)
      setError(null)
    } catch (err) {
      if (request !== openCount.current) return
      setError(`${picked.name}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }, [edited, history])

  // The queue's song opens by itself, once.
  const openedRef = useRef(false)
  useEffect(() => {
    if (queueSong === null || openedRef.current) return
    openedRef.current = true
    openQueueSong(queueSong).then(async ({ session: opened, analyse }) => {
      await open(new File([serializeSessionFile(opened)], `${queueSong.id}.json`), true)
      if (!analyse) return
      const opening = openCount.current
      setAnalysing(true)
      // The labels made meanwhile stay; everything else is the analysis's.
      analysisRef.current = analyse().then((session) => {
        const current = songRef.current
        const pass = current?.passes[0]
        // Another file was opened meanwhile.
        if (!current || !pass || opening !== openCount.current) return
        const { labels: made, editedAt } = pass.session
        const next = { ...current, passes: [{ ...pass, session: { ...session, labels: made, ...(editedAt ? { editedAt } : {}) } }, ...current.passes.slice(1)] }
        songRef.current = next
        setSong(next)
        setAnalysing(false)
      })
      await analysisRef.current
    }).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [open])

  useEffect(() => {
    if (queueSong === null || !revealed) return
    fetchResults(queueSong).then(setResults).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }, [revealed])

  /** The queue song's session as it stands, once beatsense is through the song. */
  const finishedSession = async (): Promise<LabSessionFile> => {
    setWaiting(true)
    try {
      await analysisRef.current
    } finally {
      setWaiting(false)
    }
    const session = songRef.current?.passes[0]?.session
    if (!session) throw new Error('There is no song open.')
    return session
  }

  /** Saves the queue song; whether that was everything (false when a label changed while it was being written). */
  const saveQueueSong = async (target: SongRef): Promise<boolean> => {
    const session = await finishedSession()
    await putSession(target, session)
    const everything = songRef.current?.passes[0]?.session === session
    if (everything) setEdited(false)
    return everything
  }

  const addPassFile = useCallback(async (picked: File): Promise<void> => {
    if (!songRef.current) return
    const request = openCount.current
    try {
      const session = checkSession(parseJson(await picked.text()))
      const current = songRef.current
      if (request !== openCount.current || !current) return
      const next = alignedPass(current, session, picked.name)
      update(next)
      setShown(allPasses(next))
      setError(null)
    } catch (err) {
      if (request !== openCount.current) return
      setError(`${picked.name}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }, [update])

  // A file dropped anywhere opens, or with a song open, is added as a pass.
  useEffect(() => {
    const handleDragOver = (event: DragEvent): void => event.preventDefault()
    const handleDrop = (event: DragEvent): void => {
      event.preventDefault()
      const picked = event.dataTransfer?.files[0]
      if (!picked) return
      const action = song && !/\.song\.json$/i.test(picked.name) ? addPassFile : open
      action(picked).catch(() => undefined)
    }
    window.addEventListener('dragover', handleDragOver)
    window.addEventListener('drop', handleDrop)
    return (): void => {
      window.removeEventListener('dragover', handleDragOver)
      window.removeEventListener('drop', handleDrop)
    }
  }, [open, addPassFile, song])

  /**
   * Applies an edit to the labels of a label's pass, on that pass's own clock, with where the label may go: its slice of the pass (one
   * stretch between seeks, one turn of a loop), so a move or nudge cannot carry it across a seek or a wrap.
   */
  const editPass = useCallback((id: number, change: (passLabels: Label[], label: SongLabel, reach: TimeBounds) => Label[], joinAs?: string): void => {
    if (!song) return
    const label = labels.find((candidate) => candidate.id === id)
    const pass = label ? song.passes[label.passIndex] : undefined
    if (!label || !pass) return
    history.push({ passIndex: label.passIndex, labels: pass.session.labels }, joinAs)
    update(setPassLabels(song, label.passIndex, change(pass.session.labels, label, labelBounds(pass, label.passT))))
  }, [song, labels, update, history])

  // A move is by how far it went on song time, which within one slice is the same distance on the pass's clock.
  const handleMove = useCallback((id: number, t: number): void => {
    editPass(id, (passLabels, label, reach) => moveLabel(passLabels, label.labelId, label.passT + (t - label.t), reach), `move ${id}`)
  }, [editPass])

  /** A label key at the playhead, on the first pass: what it would have added there while recording. */
  const handleAdd = useCallback((action: LabelAction, songMs: number): void => {
    // The newest song, for a key pressed before the last one has rendered.
    const current = songRef.current
    const pass = current?.passes[0]
    if (!current || !pass) return
    const slice = passSlices(pass).find(({ fromMs, toMs, offsetMs }) => songMs >= fromMs + offsetMs && songMs < toMs + offsetMs)
    if (!slice) {
      setError('This part of the song was not recorded, so it cannot be labelled.')
      return
    }
    setError(null)
    const { labels: own, earLabels = [] } = pass.session
    const t = songMs - slice.offsetMs
    const kind = labelKindFor(action, sortLabels(own).filter((label) => label.t <= t))
    const id = Math.max(0, ...own.map((label) => label.id), ...earLabels.map((label) => label.id)) + 1
    history.push({ passIndex: 0, labels: own })
    update(setPassLabels(current, 0, [...own, { id, kind, t }]))
  }, [update, history])

  const handleUndo = useCallback((): void => {
    const before = history.undo()
    if (!before || !songRef.current?.passes[before.passIndex]) return
    update(setPassLabels(songRef.current, before.passIndex, before.labels))
    setSelectedId(null)
  }, [history, update])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent): void => {
      const { key, ctrlKey, metaKey, altKey, repeat, target } = event
      const press = {
        key, ctrlKey, metaKey, altKey, repeat,
        targetTag: target instanceof HTMLElement ? target.tagName : undefined,
        targetType: target instanceof HTMLInputElement ? target.type : undefined,
      }
      if (!isUndoShortcut(press)) return
      event.preventDefault()
      handleUndo()
    }
    window.addEventListener('keydown', handleKey)
    return (): void => window.removeEventListener('keydown', handleKey)
  }, [handleUndo])

  // The playhead, with a zoomed view turning the page as it plays past the edge.
  const playheadRef = useRef<number | null>(null)
  // Read when needed: the bounds are new on every edit, and the player is built anew if this function is.
  const boundsRef = useRef(bounds)
  boundsRef.current = bounds
  const handlePosition = useCallback((t: number): void => {
    const before = playheadRef.current
    playheadRef.current = t
    setPlayheadMs(t)
    setView((old) => (before !== null && before <= old.endMs && t > old.endMs && t - before < 1000 ? panView(old, t - old.startMs, boundsRef.current) : old))
  }, [])

  const handleSaveAndClose = (): void => {
    if (queueSong === null) return
    saveQueueSong(queueSong).then((everything) => {
      if (!everything) return
      leavingRef.current = true
      // Only a tab the lab opened may close itself.
      window.close()
      if (!window.closed) window.location.href = './'
    }).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }

  /** Keeps the labels made by ear in the file, saves it, and shows the models' results from then on. */
  const handleReveal = (): void => {
    if (queueSong === null) return
    finishedSession().then(async (finished) => {
      const session: LabSessionFile = { ...finished, earLabels: finished.labels }
      await putSession(queueSong, session)
      const current = songRef.current
      const pass = current?.passes[0]
      if (!current || !pass) return
      const everything = pass.session.labels === finished.labels
      update({ ...current, passes: [{ ...pass, session: { ...pass.session, earLabels: session.earLabels } }, ...current.passes.slice(1)] })
      if (everything) setEdited(false)
    }).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
  }

  const handleDelete = useCallback((): void => {
    if (selectedId === null) return
    editPass(selectedId, (passLabels, label) => deleteLabel(passLabels, label.labelId))
    setSelectedId(null)
  }, [selectedId, editPass])

  // Delete or Backspace removes the selected label, the arrows nudge it, Escape clears the selection.
  useEffect(() => {
    if (selectedId === null) return undefined
    const handleKey = (event: KeyboardEvent): void => {
      // A checkbox or a slider that has the focus takes no arrows from a selected label; a text box does.
      if (event.target instanceof HTMLInputElement && isTyping({ targetTag: 'INPUT', targetType: event.target.type })) return
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault()
        handleDelete()
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        const step = nudgeStepMs(view, plotWidth, event.shiftKey) * (event.key === 'ArrowLeft' ? -1 : 1)
        editPass(selectedId, (passLabels, label, reach) => nudgeLabel(passLabels, label.labelId, step, reach), `move ${selectedId}`)
      } else if (event.key === 'Escape') {
        setSelectedId(null)
      }
    }
    window.addEventListener('keydown', handleKey)
    return (): void => window.removeEventListener('keydown', handleKey)
  }, [selectedId, editPass, handleDelete, view, plotWidth])

  // Leaving with unsaved edits asks first.
  useEffect(() => {
    if (!edited) return undefined
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (!leavingRef.current) event.preventDefault()
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return (): void => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [edited])

  const handleToggleSource = (key: SourceKey): void => {
    const next = new Set(hidden)
    if (!next.delete(key)) next.add(key)
    setHidden(next)
  }

  const handleToggle = (passIndex: number): void => {
    const next = new Set(shown)
    if (next.has(passIndex)) next.delete(passIndex)
    else next.add(passIndex)
    setShown(next)
  }

  const handleNudgePass = (passIndex: number, deltaMs: number): void => {
    if (!song) return
    update(setPassOffset(song, passIndex, song.passes[passIndex]!.offsetMs + deltaMs))
  }

  const handleRealign = (passIndex: number): void => {
    if (!song) return
    const { offsetMs, alignment } = placePass(song.passes[0]!, song.passes[passIndex]!.session)
    if (!alignment) setError(`Pass ${passIndex + 1} could not be matched to the first pass; it keeps the player's or a start-to-start position.`)
    update(setPassOffset(song, passIndex, offsetMs, alignment))
  }

  const handleRemovePass = (passIndex: number): void => {
    if (!song) return
    const next = removePass(song, passIndex)
    // The passes after it have moved up, so the history no longer names the right ones.
    history.clear()
    update(next)
    setShown(allPasses(next))
    setSelectedId(null)
  }

  const handleExport = (): void => {
    if (!song || !source) return
    if (queueSong !== null && !multiPass && source.name === `${queueSong.id}.json`) {
      saveQueueSong(queueSong)
        .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      return
    }
    if (!multiPass && source.session) downloadJson(serializeSessionFile(song.passes[0]!.session), editedFileName(source.name))
    else downloadJson(serializeSongFile(song), songFileName(song.title))
    setEdited(false)
  }

  const selected = labels.find(({ id }) => id === selectedId) ?? null
  const selectedGroup = selected ? groups.find(({ members }) => members.some(({ id }) => id === selected.id)) ?? null : null
  const origin = song ? songOrigin(song) : 0
  const tagSuffix = useCallback((id: number): string => (multiPass ? String(fromViewId(id).passIndex + 1) : ''), [multiPass])

  return (
    <div className='lab review'>
      <header className='lab-bar'>
        <h1 className='lab-title'>beatsense review</h1>
        <div className='lab-controls'>
          <label className='lab-button review-open'>
            Open
            <input
              type='file'
              accept='application/json,.json'
              onChange={(event): void => {
                const picked = event.target.files?.[0]
                event.target.value = ''
                if (picked) open(picked).catch(() => undefined)
              }}
            />
          </label>
          <label className={`lab-button review-open${song ? '' : ' review-disabled'}`} title='Another pass over the same song: a session exported from the lab. It is aligned to the first pass by its onsets.'>
            Add pass
            <input
              type='file'
              accept='application/json,.json'
              disabled={!song}
              onChange={(event): void => {
                const picked = event.target.files?.[0]
                event.target.value = ''
                if (picked) addPassFile(picked).catch(() => undefined)
              }}
            />
          </label>
          <button type='button' className='lab-button' onClick={handleExport} disabled={!song}>
            {queueSong !== null && !multiPass ? 'Save' : !multiPass && source?.session ? 'Export session' : 'Export song'}{edited ? ' *' : ''}
          </button>
          <button type='button' className='lab-button' onClick={handleUndo} disabled={history.size() === 0} title='Take back the last change to a label'>
            Undo <kbd>Ctrl Z</kbd>
          </button>
          <a className='lab-link' href='./'>Lab</a>
        </div>
        <p className='lab-status' role='status'>
          {!song && !error && queueSong !== null && <span>Loading the song...</span>}
          {analysing && <span>{waiting ? 'Saves as soon as beatsense is through the song...' : 'beatsense is going through the song in the background; label away.'}</span>}
          {!song && !error && queueSong === null && <span>Open or drop a session exported from the lab, or a song. Drop more sessions of the same song to add passes.</span>}
          {song && reference && (
            <>
              <label className='review-title'>
                Song{' '}
                <input
                  value={song.title}
                  onChange={(event): void => update({ ...song, title: event.target.value })}
                  aria-label='Song title'
                />
              </label>
              <span>Length <b>{formatTime(bounds.endMs - bounds.startMs)}</b></span>
              <span>Passes <b>{song.passes.length}</b></span>
              <span>Recorded <b>{new Date(reference.recordedAt).toLocaleString()}</b></span>
            </>
          )}
          {error && <span className='lab-status-error'>{error}</span>}
        </p>
      </header>
      {song && shownData && (
        <main className='review-main'>
          {multiPass && (
            <PassList song={song} shown={shown} onToggle={handleToggle} onNudge={handleNudgePass} onRealign={handleRealign} onRemove={handleRemovePass} />
          )}
          <div className='review-labels'>
            {LABEL_KINDS.map((kind) => {
              const { passes, groups: count, agreed } = agreement[kind]
              const counted = labels.filter((label) => label.kind === kind).length
              return (
                <span
                  key={kind}
                  className='review-label-count'
                  style={{ borderColor: LABEL_INFO[kind].color }}
                  title={multiPass && passes > 1 ? `${agreed} of ${count} moments are labelled by all ${passes} passes that labelled ${LABEL_INFO[kind].name.toLowerCase()}s (within ${AGREE_MS} ms)` : undefined}
                >
                  {LABEL_INFO[kind].name} <b>{counted}</b>
                  {multiPass && passes > 1 && <> agreed <b>{agreed}</b>/{count}</>}
                </span>
              )
            })}
          </div>
          {queueSong !== null && !multiPass && (
            <QueueReviewBar song={queueSong} revealed={revealed} onReveal={handleReveal} onAdd={handleAdd} positionMs={playheadMs} onPosition={handlePosition} onPlayer={setPlayer} arrowsSeek={selectedId === null} onSaveAndClose={handleSaveAndClose} />
          )}
          {revealed && queueSong !== null && <SourceTable sources={sources} hidden={hidden} onToggle={handleToggleSource} />}
          <SessionTimeline
            data={shownData}
            bounds={bounds}
            view={view}
            onViewChange={setView}
            labels={labels}
            selectedId={selectedId}
            onSelect={setSelectedId}
            onMove={handleMove}
            tagSuffix={tagSuffix}
            playheadMs={playheadMs}
            player={player}
            onPlotWidth={setPlotWidth}
          />
          <p className='review-selected'>
            {selected ? (
              <>
                <span>
                  <b>{LABEL_INFO[selected.kind].name}</b>
                  {multiPass && <> of pass <b>{fromViewId(selected.id).passIndex + 1}</b></>} at <b>{formatTime(selected.t - origin, true)}</b>
                  {multiPass && selectedGroup && (
                    <> (labelled by <b>{selectedGroup.members.length}</b> of {agreement[selected.kind].passes} passes)</>
                  )}
                </span>
                <button type='button' className='lab-button' onClick={handleDelete}>Delete</button>
                <span className='review-hint'>
                  Drag to move, arrows move it {(nudgeStepMs(view, plotWidth, false) / 1000).toFixed(2)} s (Shift: ten times that; zoom in for finer), Delete removes (a riser's start and end together), Escape deselects.
                  Click again for the next label on the same spot; [ and ] step through the labels.
                </span>
              </>
            ) : (
              <span className='review-hint'>
                Click a label to select it, or focus the timeline and press [ or ]. Wheel zooms, drag pans, double-click shows the whole song.
                {multiPass && ' The model\'s lanes are the first pass\'s; tags carry their pass number.'}
              </span>
            )}
          </p>
          <span className='review-visually-hidden' aria-live='polite'>
            {selected
              ? `${LABEL_INFO[selected.kind].name}${multiPass ? ` of pass ${fromViewId(selected.id).passIndex + 1}` : ''} at ${formatTime(selected.t - origin, true)} selected`
              : ''}
          </span>
        </main>
      )}
    </div>
  )
}
