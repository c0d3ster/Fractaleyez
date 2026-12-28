/** Where the audio analysis can be shown: the expanded config's Audio column, the sidebar's Audio section and the phone's Audio tab. */
export type AnalysisSurface = 'expanded' | 'sidebar' | 'mobile'

// Whether the BeatSense analysis is shown in each place, remembered in this browser. The expanded config has room for it and always
// showed it, so it starts on there; the sidebar and the phone share the main thread's time with the visuals, so it starts off.
export const ANALYSIS_SHOWN_DEFAULT: Record<AnalysisSurface, boolean> = { expanded: true, sidebar: false, mobile: false }

const keyOf = (surface: AnalysisSurface): string => `showAudioAnalysis.${surface}`

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

// Storage can throw on access (disabled, private window), so even looking it up is guarded.
const defaultStorage = (): StorageLike | undefined => {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}

/** Whether the analysis is shown in a place: what was last picked there in this browser, or that place's default. */
export const readAnalysisShown = (surface: AnalysisSurface, storage: StorageLike | undefined = defaultStorage()): boolean => {
  try {
    const value = storage?.getItem(keyOf(surface)) ?? null
    return value === 'on' ? true : value === 'off' ? false : ANALYSIS_SHOWN_DEFAULT[surface]
  } catch {
    return ANALYSIS_SHOWN_DEFAULT[surface]
  }
}

export const writeAnalysisShown = (surface: AnalysisSurface, shown: boolean, storage: StorageLike | undefined = defaultStorage()): void => {
  try {
    storage?.setItem(keyOf(surface), shown ? 'on' : 'off')
  } catch {
    // Blocked storage: the pick still applies for this visit, it is just not remembered.
  }
}
