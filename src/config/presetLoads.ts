let loads = 0

/** How many whole looks have replaced the live config: a preset, or what a premium preview puts back. Edits of single settings do not count. */
export const presetLoadCount = (): number => loads

/** Call right after a whole look is written to `window.config`, so a layer can crossfade to it instead of following each setting. */
export const countPresetLoad = (): void => {
  loads += 1
}

let keeping = false

/** Runs `run` (a revert) so that it leaves a preset which is still loading to arrive, instead of dropping it. */
export const keepingPresetLoad = (run: () => void): void => {
  keeping = true
  try {
    run()
  } finally {
    keeping = false
  }
}

export const isKeepingPresetLoad = (): boolean => keeping
