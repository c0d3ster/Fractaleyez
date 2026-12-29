import React, { useCallback, useEffect, useMemo, useState } from 'react'

import { LabelButtons } from '../LabelButtons'
import type { LocalPlayer } from '../player/localPlayer'
import { useSongKeys } from '../player/useSongKeys'
import { countLabels, isRiserOpen, LABEL_INFO, openSection, type LabelAction } from '../recording/labels'
import { labelMarks } from '../recording/songMarks'
import { formatTime, type View } from '../recording/timeline'
import type { TimelineData } from '../review/drawTimeline'
import { SessionTimeline } from '../review/SessionTimeline'
import type { QueueLabels } from './useQueueLabels'

const REFRESH_MS = 50
const NUDGE_MS = 1000 / 60
const NUDGE_SHIFT_MS = 100

type QueueTimelineProps = {
  player: LocalPlayer | null
  labelling: QueueLabels
  actions: readonly LabelAction[]
}

/** The whole queue song under the HUDs, in the Section HUD's place: your labels on it, to add, drag, nudge and delete while it plays. */
export const QueueTimeline = ({ player, labelling, actions }: QueueTimelineProps): React.ReactElement => {
  const { labels, bounds, selectedId, select, add, move, nudge, remove, undo, canUndo } = labelling
  const [positionMs, setPositionMs] = useState(0)
  const [view, setView] = useState<View>(bounds)
  useEffect(() => setView(bounds), [bounds])

  useEffect(() => {
    if (!player) return undefined
    const timer = window.setInterval(() => setPositionMs(player.positionMs()), REFRESH_MS)
    return (): void => window.clearInterval(timer)
  }, [player])

  useSongKeys({ player, onAdd: add, arrowsSeek: selectedId === null, onUndo: undo })

  useEffect(() => {
    if (selectedId === null) return undefined
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === 'Delete' || event.key === 'Backspace') remove(selectedId)
      else if (event.key === 'Escape') select(null)
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') nudge(selectedId, (event.shiftKey ? NUDGE_SHIFT_MS : NUDGE_MS) * (event.key === 'ArrowLeft' ? -1 : 1))
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', handleKey)
    return (): void => window.removeEventListener('keydown', handleKey)
  }, [selectedId, remove, select, nudge])

  const data = useMemo((): TimelineData => ({
    originMs: 0, frames: [], runs: [], beats: [], drumHits: [], levelPeaks: [], bpmRange: { min: 60, max: 180 },
    sources: [{ name: 'Yours', marks: labelMarks(labels, bounds.endMs) }],
  }), [labels, bounds])
  const before = labels.filter(({ t }) => t <= positionMs)
  const status = { labelCounts: countLabels(labels), riserOpen: isRiserOpen(before), runningSection: openSection(before) }
  const handleButton = useCallback((action: LabelAction): void => {
    if (player) add(action, player.positionMs())
  }, [player, add])
  const selected = labels.find(({ id }) => id === selectedId)

  return (
    <>
      <SessionTimeline
        data={data}
        bounds={bounds}
        view={view}
        onViewChange={setView}
        labels={labels}
        selectedId={selectedId}
        onSelect={select}
        onMove={move}
        playheadMs={positionMs}
        player={player}
      />
      <LabelButtons controls={{ status, recording: player !== null, addLabel: handleButton }} actions={actions} name='Song and riser labels' />
      <div className='lab-labels'>
        <button type='button' className='lab-label-button' onClick={undo} disabled={!canUndo} title='Take back the last change: a label added, moved or deleted'>
          Undo <kbd>Ctrl Z</kbd>
        </button>
      </div>
      <p className='lab-queue-hint'>
        {selected
          ? <><b>{LABEL_INFO[selected.kind].name}</b> at {formatTime(selected.t, true)}: drag it, arrows nudge it (Shift: 0.1 s), Delete removes it, Escape lets go</>
          : 'Drag the timeline to scan, wheel zooms (Shift and drag pans). Space plays, arrows skip 5 s (Shift: 1 s), Ctrl+Z undoes.'}
      </p>
    </>
  )
}
