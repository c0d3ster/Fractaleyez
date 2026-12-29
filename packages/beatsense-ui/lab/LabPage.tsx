import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { BeatHud, FrequencyHud, HudProvider, SectionHud, type AnalysisSource, type DrumThresholds } from 'beatsense-ui'

import { LabSession, type LabPhase } from './labSession'
import { LabelButtons } from './LabelButtons'
import { PlayerBar } from './player/PlayerBar'
import { QueueBar } from './queue/QueueBar'
import { QueueTimeline } from './queue/QueueTimeline'
import { useQueueLabels } from './queue/useQueueLabels'
import { useSongQueue } from './queue/useSongQueue'
import { RecordBar } from './RecordBar'
import { countLabels, DRUM_LABEL_KINDS, SONG_LABEL_KINDS, type LabelAction } from './recording/labels'
import { LIVE_WINDOW_MS } from './recording/liveView'
import { DrumStrip } from './strips/DrumStrip'
import { SongStrip } from './strips/SongStrip'
import { StatusLine } from './StatusLine'
import { useRecording } from './useRecording'

// Until the analysis starts the HUDs read nothing and draw empty.
const EMPTY_SOURCE: AnalysisSource = {}

// The drum buttons under the Frequency HUD's drum lights (a 2 by 2 block, like their keys); the song labels and the riser toggle under
// the Section HUD.
const SONG_ACTIONS: readonly LabelAction[] = [...SONG_LABEL_KINDS, 'riser']

// The Section HUD's default view; it reports its own on mount.
const SECTION_VIEW_MS = 60000

/** What the HUDs may read in blind mode: the sound (the waveform, the band levels) with its tempo and key, not what the models make of it. */
const blindSource = ({ now, getBeatTimeline, getTempo, getKey, getEnabledBands, getIgnoreMs }: AnalysisSource): AnalysisSource =>
  ({ now, getBeatTimeline, getTempo, getKey, getEnabledBands, getIgnoreMs })

const START_LABELS: Record<LabPhase, string> = {
  idle: 'Start',
  starting: 'Starting...',
  running: 'Listening',
  failed: 'Retry',
}

/** The lab: a bar with the controls and the status on top, the three HUDs filling the rest of the window. */
export const LabPage = (): React.ReactElement => {
  const [session] = useState(() => new LabSession())
  const [phase, setPhase] = useState<LabPhase>('idle')
  const [source, setSource] = useState<AnalysisSource>(EMPTY_SOURCE)
  const [enabledBands, setEnabledBands] = useState<readonly boolean[]>(() => session.getEnabledBands())
  const [drumThresholds, setDrumThresholds] = useState<DrumThresholds>(() => session.getDrumThresholds())
  const recording = useRecording(session)
  // With a queue of songs the lab labels those, anywhere in the song, and records nothing (the live result is worked out on its own).
  const [listOn, setListOn] = useState(true)
  // Lists that arrive once a recording has begun wait for it to stop.
  const listActive = listOn && !recording.recording
  const queue = useSongQueue(session, phase, listActive)
  const queued = queue.lists.length > 0 && listActive
  const labelling = useQueueLabels(phase, queue.list, queued ? queue.id : undefined, queue.markSaved)
  // Hides the models' output, for labelling by ear. On from the start with a song queue.
  const [blindChoice, setBlind] = useState<boolean | null>(null)
  const blind = blindChoice ?? queued
  const hudSource = useMemo(() => (blind ? blindSource(source) : source), [blind, source])
  // Each HUD's view, which the strip under it follows (set by the HUD on mount and as it zooms).
  const [beatViewMs, setBeatViewMs] = useState(LIVE_WINDOW_MS)
  const [sectionViewMs, setSectionViewMs] = useState(SECTION_VIEW_MS)

  // The page's frame rate shows from the start, so a slow page shows before the analysis runs too.
  useEffect(() => session.watchFrames(), [session])

  const handleStart = useCallback(async (): Promise<void> => {
    setPhase('starting')
    await session.start()
    setPhase(session.status().phase)
    setSource(session.getSource() ?? EMPTY_SOURCE)
  }, [session])

  const handleEnabledBandsChange = useCallback((next: boolean[]): void => {
    session.setEnabledBands(next)
    setEnabledBands(next)
  }, [session])

  const handleDrumThresholdsChange = useCallback((next: DrumThresholds): void => {
    session.setDrumThresholds(next)
    setDrumThresholds(next)
  }, [session])

  const player = phase === 'running' ? session.getPlayer() : null
  const drumControls = {
    status: { labelCounts: countLabels(labelling.labels), riserOpen: false, runningSection: null },
    recording: player !== null,
    addLabel: (action: LabelAction): void => {
      if (player) labelling.add(action, player.positionMs())
    },
  }

  const handleList = (): void => {
    if (queued && labelling.edited && !window.confirm('Your labels on this song are not saved. Leave the song list anyway?')) return
    if (recording.recording) return
    session.getPlayer()?.pause()
    setListOn(!listOn)
  }

  return (
    <div className='lab'>
      <header className='lab-bar'>
        <h1 className='lab-title'>beatsense lab</h1>
        <div className='lab-controls'>
          <button type='button' className='lab-button' onClick={handleStart} disabled={phase === 'starting' || phase === 'running'}>
            {START_LABELS[phase]}
          </button>
          {!queued && <RecordBar controls={recording} phase={phase} />}
          <button type='button' className={`lab-label-button${blind ? ' lab-label-active' : ''}`} aria-pressed={blind} onClick={(): void => setBlind(!blind)} title='Hide what the models hear: the sections, riser, drums and grid'>
            Blind
          </button>
          {queue.lists.length > 0 && (
            <button type='button' className={`lab-label-button${queued ? ' lab-label-active' : ''}`} aria-pressed={queued} disabled={recording.recording} onClick={handleList} title='On: label the loaded list of songs, nothing is recorded. Off: the lab as usual, to open a track and record.'>
              Song list
            </button>
          )}
        </div>
        {queued && <QueueBar queue={queue} labelling={labelling} phase={phase} />}
        <PlayerBar session={session} phase={phase} recording={recording} queued={queued} />
      </header>
      <div className='lab-body'>
        {/* The stats in a column beside the HUDs, in the room the centered HUDs leave, rather than a row of their own. */}
        <aside className='lab-side'>
          <StatusLine session={session} phase={phase} />
        </aside>
        <main className='lab-huds'>
          <HudProvider source={hudSource} ticker={session.ticker}>
            <div className='lab-hud lab-hud-frequency'>
              <FrequencyHud
                enabledBands={enabledBands}
                onEnabledBandsChange={handleEnabledBandsChange}
                drumThresholds={drumThresholds}
                onDrumThresholdsChange={handleDrumThresholdsChange}
              />
              <LabelButtons controls={queued ? drumControls : recording} actions={DRUM_LABEL_KINDS} name='Drum labels' />
            </div>
            <div className='lab-hud lab-hud-beat'>
              <BeatHud confidences onViewChange={setBeatViewMs} />
              {!blind && <DrumStrip session={session} windowMs={beatViewMs} />}
            </div>
            <div className='lab-hud lab-hud-section'>
              {!blind && <SectionHud onViewChange={setSectionViewMs} />}
              {queued ? (
                <QueueTimeline player={player} labelling={labelling} actions={SONG_ACTIONS} />
              ) : (
                <>
                  <SongStrip session={session} windowMs={sectionViewMs} blind={blind} />
                  <LabelButtons controls={recording} actions={SONG_ACTIONS} name='Song and riser labels' />
                </>
              )}
            </div>
          </HudProvider>
        </main>
      </div>
    </div>
  )
}
