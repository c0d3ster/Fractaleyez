import { computeSides, isSidesRequest, SidesResult } from './logo-sides'

// Traces a logo image's walls and fills its caps' copy off the main thread (see computeSidesOffThread).
self.onmessage = ({ data }: MessageEvent<unknown>): void => {
  if (!isSidesRequest(data)) return
  const { id, width, height, cutoff } = data
  const sides = computeSides(data.data, width, height, cutoff)
  const result: SidesResult = { id, ...sides }
  self.postMessage(result, { transfer: [sides.filled.buffer, sides.walls.positions.buffer, sides.walls.colors.buffer, sides.walls.indices.buffer] })
}
