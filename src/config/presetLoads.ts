let loads = 0

/** How many whole looks have replaced the live config: a preset, or what a premium preview puts back. Edits of single settings do not count. */
export const presetLoadCount = (): number => loads

/** Call right after a whole look is written to `window.config`, so a layer can crossfade to it instead of following each setting. */
export const countPresetLoad = (): void => {
  loads += 1
}
