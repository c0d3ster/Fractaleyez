import React, { Suspense, useState } from 'react'
import classNames from 'classnames'
import '../config/EffectChips.css'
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
 * The BeatSense analysis behind a switch: the Frequency, Beat and Section HUDs under an Analysis chip that shows or hides them. Each place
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
      <button
        type='button'
        className={classNames('effect-chip audio-analysis__switch', { 'effect-chip--on': shown })}
        aria-pressed={shown}
        {...info(DESCRIPTION)}
        onClick={toggle}
      >
        <span className='effect-chip__label'>Analysis</span>
      </button>
      {shown && (
        <Suspense fallback={null}>
          <AnalysisHuds heights={heights} provided={provided} />
        </Suspense>
      )}
    </div>
  )
}
