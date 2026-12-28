import React, { Suspense, useState } from 'react'
import './AudioAnalysis.css'

import { type AnalysisSurface, readAnalysisShown, writeAnalysisShown } from '../../utils/storedAnalysisShown'
import { useInfo } from '../config/info/info'
import type { AnalysisHeights } from './AnalysisHuds'

// The HUDs and the library that draws them load when the analysis is first shown, so a place that keeps it hidden never pays for them.
const AnalysisHuds = React.lazy(() => import('./AnalysisHuds').then((module) => ({ default: module.AnalysisHuds })))

type AudioAnalysisProps = {
  surface: AnalysisSurface
  heights?: AnalysisHeights
  /** The place already has the HUDs' context around it (the expanded config). Elsewhere this brings its own. */
  provided?: boolean
}

const DESCRIPTION = 'Analysis: what BeatSense hears in the music. The frequency bands, the beats and tempo, and the sections of the song.'

/**
 * The BeatSense analysis as a section that drops down: a full-width Analysis row with an arrow, like the palette picker's, that opens
 * onto the Frequency, Beat and Section HUDs. Each place
 * it is in remembers its own pick in this browser (storedAnalysisShown.ts). Hidden, the HUDs are not mounted and not even loaded, so
 * they cost nothing.
 */
export const AudioAnalysis = ({ surface, heights = {}, provided = false }: AudioAnalysisProps): React.ReactElement => {
  const info = useInfo()
  const [shown, setShown] = useState(() => readAnalysisShown(surface))
  const toggle = (): void => {
    writeAnalysisShown(surface, !shown)
    setShown(!shown)
  }
  return (
    <div className='audio-analysis' data-audio-analysis={surface} data-shown={shown ? 'yes' : 'no'}>
      <button type='button' className='audio-analysis__toggle' aria-expanded={shown} {...info(DESCRIPTION)} onClick={toggle}>
        <span className='audio-analysis__name'>Analysis</span>
        <span className='audio-analysis__chevron' aria-hidden>{shown ? '▾' : '▸'}</span>
      </button>
      {shown && (
        <Suspense fallback={null}>
          <AnalysisHuds heights={heights} provided={provided} />
        </Suspense>
      )}
    </div>
  )
}
