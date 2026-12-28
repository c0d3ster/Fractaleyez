import React from 'react'
import { BeatHud, SectionHud } from 'beatsense-ui'

import { AppHudProvider } from './AppHudProvider'
import { ConnectedFrequencyHud } from './ConnectedFrequencyHud'

/** The HUDs' heights in their own units, where a place needs them other than their defaults. */
export type AnalysisHeights = { frequencyBars?: number; beatWaveform?: number; beatDrumRow?: number; sectionStrip?: number }

type AnalysisHudsProps = {
  heights: AnalysisHeights
  /** The place already has the HUDs' context around it (the expanded config). Elsewhere this brings its own. */
  provided: boolean
}

/** The three BeatSense HUDs stacked: Frequency, Beat with its drum row, Section. A module of its own, so it loads only once it is shown. */
export const AnalysisHuds = ({ heights, provided }: AnalysisHudsProps): React.ReactElement => {
  const huds = (
    <>
      <ConnectedFrequencyHud barHeight={heights.frequencyBars} />
      <BeatHud drumRow waveformHeight={heights.beatWaveform} drumRowHeight={heights.beatDrumRow} />
      <SectionHud stripHeight={heights.sectionStrip} />
    </>
  )
  return provided ? huds : <AppHudProvider>{huds}</AppHudProvider>
}
