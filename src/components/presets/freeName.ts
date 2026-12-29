import { toLabel } from '../../utils/presetLabel'

/** `base` with the smallest number from 2 up that no listed preset reads as. */
export const freeName = (base: string, presets: readonly { name: string }[]): string => {
  const taken = new Set(presets.map(p => toLabel(p.name)))
  for (let n = 2; ; n++) {
    const candidate = `${base} ${n}`
    if (!taken.has(toLabel(candidate))) return candidate
  }
}
