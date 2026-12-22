import type { RegionsState } from '../visualization/person-mask'

/** What the status line over the visual says about the people regions, or null when there is nothing to tell. */
export const peopleStatusText = ({ phase, percent, message, usesCamera }: RegionsState): string | null => {
  const camera = usesCamera ? 'Camera on' : null
  if (phase === 'downloading') return [camera, `Downloading the people model, ${percent}%`].filter(Boolean).join(' · ')
  if (phase === 'starting') return [camera, 'Starting to find people'].filter(Boolean).join(' · ')
  if (phase === 'failed') return message
  return camera
}
