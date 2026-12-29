import { useCallback, useEffect, useRef, useState } from 'react'

import type { LabPhase } from '../labSession'
import { deleteLabel, moveLabel, nudgeLabel, type TimeBounds } from '../recording/labelEdits'
import { labelKindFor, sortLabels, type Label, type LabelAction } from '../recording/labels'
import { parseSessionFile, withLabels, type LabSessionFile } from '../recording/sessionFile'
import { UndoHistory } from '../recording/undoHistory'
import { openQueueSong } from './openQueueSong'
import { fetchSession, putSession, settled, statusOf } from './songQueueApi'
import { messageOf, type SongQueue } from './useSongQueue'

export type QueueLabels = {
  /** On song time, sorted. */
  labels: readonly Label[]
  bounds: TimeBounds
  selectedId: number | null
  edited: boolean
  /** Whether the song is open, so it can be labelled and saved. */
  ready: boolean
  /** Whether beatsense is still going through the song. */
  analysing: boolean
  saving: boolean
  error: string | null
  select: (id: number | null) => void
  add: (action: LabelAction, songMs: number) => void
  move: (id: number, t: number) => void
  nudge: (id: number, deltaMs: number) => void
  remove: (id: number) => void
  /** Takes back the last change, whatever it was. */
  undo: () => void
  canUndo: boolean
  /**
   * Saves the song once beatsense is through it; `reveal` first keeps the labels as made by ear, `noDrops` notes that it has none. Resolves to
   * whether that was everything: false when a label changed while it was being written.
   */
  save: (how?: { reveal?: boolean; noDrops?: boolean }) => Promise<boolean>
}

const NO_BOUNDS: TimeBounds = { startMs: 0, endMs: 1 }

/** The labels of the queue song shown, made and changed anywhere in the song: nothing is recorded, so they are on song time. */
export const useQueueLabels = (phase: LabPhase, list: string | undefined, id: string | undefined, markSaved: SongQueue['markSaved']): QueueLabels => {
  const [labels, setLabels] = useState<readonly Label[]>([])
  const [bounds, setBounds] = useState<TimeBounds>(NO_BOUNDS)
  const [selectedId, select] = useState<number | null>(null)
  const [edited, setEdited] = useState(false)
  const [analysing, setAnalysing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The newest labels, for a key pressed before the last one has rendered.
  const labelsRef = useRef<readonly Label[]>([])
  const nextIdRef = useRef(1)
  const [history] = useState(() => new UndoHistory<readonly Label[]>())
  const baseRef = useRef<Promise<LabSessionFile> | null>(null)
  // Runs the song's analysis (again), when it had to be analysed.
  const analyseRef = useRef<(() => Promise<LabSessionFile>) | null>(null)
  const [ready, setReady] = useState(false)

  const show = useCallback((session: LabSessionFile): void => {
    history.clear()
    labelsRef.current = session.labels
    nextIdRef.current = Math.max(0, ...session.labels.map((label) => label.id), ...(session.earLabels ?? []).map((label) => label.id)) + 1
    setLabels(session.labels)
    setBounds({ startMs: session.startMs, endMs: session.endMs })
    setEdited(false)
  }, [history])

  useEffect(() => {
    if (phase !== 'running' || list === undefined || id === undefined) return undefined
    let current = true
    baseRef.current = null
    analyseRef.current = null
    setReady(false)
    history.clear()
    labelsRef.current = []
    setLabels([])
    setBounds(NO_BOUNDS)
    select(null)
    setEdited(false)
    setAnalysing(false)
    setError(null)
    openQueueSong({ list, id }).then(async ({ session, analyse }) => {
      if (!current) return
      show(session)
      analyseRef.current = analyse
      baseRef.current = analyse ? analyse() : Promise.resolve(session)
      setReady(true)
      if (!analyse) return
      setAnalysing(true)
      await baseRef.current
      if (current) setAnalysing(false)
    }).catch((err: unknown) => {
      if (!current) return
      setAnalysing(false)
      setError(messageOf(err))
    })
    return (): void => {
      current = false
    }
  }, [phase, list, id, show, history])

  // Back from the review page: its changes to a saved song show here too.
  useEffect(() => {
    if (list === undefined || id === undefined || edited || saving) return undefined
    const handleFocus = (): void => {
      const before = baseRef.current
      const labelsBefore = labelsRef.current
      if (!before) return
      before.then(async (base) => {
        if (base.earLabels === undefined) return
        const session = parseSessionFile(await (await fetchSession({ list, id })).text())
        if (baseRef.current !== before || labelsRef.current !== labelsBefore) return
        baseRef.current = Promise.resolve(session)
        show(session)
      }).catch((err: unknown) => setError(messageOf(err)))
    }
    window.addEventListener('focus', handleFocus)
    return (): void => window.removeEventListener('focus', handleFocus)
  }, [list, id, edited, saving, show])

  useEffect(() => {
    if (!edited) return undefined
    const handleBeforeUnload = (event: BeforeUnloadEvent): void => event.preventDefault()
    window.addEventListener('beforeunload', handleBeforeUnload)
    return (): void => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [edited])

  const change = useCallback((next: readonly Label[], joinAs?: string): void => {
    history.push(labelsRef.current, joinAs)
    labelsRef.current = next
    setLabels(next)
    setEdited(true)
  }, [history])

  const add = useCallback((action: LabelAction, songMs: number): void => {
    if (!baseRef.current) return
    const own = labelsRef.current
    const kind = labelKindFor(action, own.filter((label) => label.t <= songMs))
    change(sortLabels([...own, { id: nextIdRef.current++, kind, t: songMs }]))
  }, [change])

  const remove = useCallback((labelId: number): void => {
    change(deleteLabel(labelsRef.current, labelId))
    select(null)
  }, [change])

  const undo = useCallback((): void => {
    const before = history.undo()
    if (!before) return
    labelsRef.current = before
    setLabels(before)
    setEdited(true)
    // The selected label may be one that is gone again.
    select((selected) => (before.some((label) => label.id === selected) ? selected : null))
  }, [history])

  const move = useCallback((labelId: number, t: number): void => change(moveLabel(labelsRef.current, labelId, t, bounds), `move ${labelId}`), [change, bounds])
  const nudge = useCallback((labelId: number, deltaMs: number): void => change(nudgeLabel(labelsRef.current, labelId, deltaMs, bounds), `move ${labelId}`), [change, bounds])

  const save = useCallback(async ({ reveal = false, noDrops = false }: { reveal?: boolean; noDrops?: boolean } = {}): Promise<boolean> => {
    if (list === undefined || id === undefined || !baseRef.current) throw new Error('The song is still loading.')
    setSaving(true)
    setError(null)
    try {
      const own = await baseRef.current.catch((err: unknown) => {
        // The background run failed: once more, so the labels can still be saved.
        if (!analyseRef.current) throw err
        baseRef.current = analyseRef.current()
        return baseRef.current
      })
      const made = labelsRef.current
      const session = settled({
        ...withLabels(own, made),
        ...(reveal && own.earLabels === undefined ? { earLabels: [...made] } : {}),
        ...(noDrops ? { noDrops: true } : {}),
      })
      await putSession({ list, id }, session)
      baseRef.current = Promise.resolve(session)
      // A label added while it was being written still has to be saved.
      const everything = labelsRef.current === made
      if (everything) setEdited(false)
      markSaved(id, statusOf(session))
      return everything
    } catch (err) {
      setError(`Not saved: ${messageOf(err)}`)
      throw err
    } finally {
      setSaving(false)
    }
  }, [list, id, markSaved])

  return { labels, bounds, selectedId, edited, ready, analysing, saving, error, select, add, move, nudge, remove, undo, canUndo: history.size() > 0, save }
}
