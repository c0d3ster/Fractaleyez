import type { Mask } from './masks'

const EDGE = 128

/**
 * How far a person leans: the line that fits their whole outline best from the feet to the head, in radians clockwise from straight up as
 * the frame is drawn (`aspect` is its width over its height). It needs no head, chest or hips to be told apart, so an arm or a head of
 * hair pulls it a little and never throws it. Someone wider than they are tall (only the shoulders show) leans less than their line does,
 * since it says little about them. Null with nobody in the grid.
 */
export const bodyLean = ({ data, width, height }: Mask, aspect: number): number | null => {
  let [sum, sumX, sumY, sumXX, sumYY, sumXY] = [0, 0, 0, 0, 0, 0]
  data.forEach((value, index) => {
    if (value < EDGE) return
    const x = (((index % width) + 0.5) / width) * aspect
    const y = (Math.floor(index / width) + 0.5) / height
    sum += value
    sumX += value * x
    sumY += value * y
    sumXX += value * x * x
    sumYY += value * y * y
    sumXY += value * x * y
  })
  if (sum === 0) return null
  const across = sumXX / sum - (sumX / sum) ** 2
  const down = sumYY / sum - (sumY / sum) ** 2
  const both = sumXY / sum - (sumX * sumY) / sum ** 2
  const spread = Math.max(across, down)
  return spread > 0 ? Math.atan(-both / spread) : 0
}
