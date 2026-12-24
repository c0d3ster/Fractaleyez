/* eslint-disable no-bitwise -- it reads and writes the bits of numbers */
// Turns the downloaded .pack8 file back into the FP16 .onnx the runtime takes. Made by browser-vision-bench's scripts/pack8.py, which
// describes the format: each weight is sent as 8 bits and a scale per channel, everything else as it was.

type PackedTensor = [offset: number, count: number, stride: number, channels: number]
type Header = { size: number; tensors: PackedTensor[] }

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0

const isHeader = (value: unknown): value is Header =>
  typeof value === 'object' && value !== null && 'format' in value && value.format === 'pack8' && 'version' in value && value.version === 1
  && 'size' in value && isCount(value.size)
  && 'tensors' in value && Array.isArray(value.tensors) && value.tensors.every((tensor) => Array.isArray(tensor) && tensor.length === 4 && tensor.every(isCount))

const floatBits = new Uint32Array(1)
const float = new Float32Array(floatBits.buffer)

/** The FP16 nearest to a number, as its 16 bits. Ties go to the even one, like NumPy, so the file comes out byte for byte. */
export const toHalf = (value: number): number => {
  float[0] = value
  const bits = floatBits[0] ?? 0
  const sign = (bits >>> 16) & 0x8000
  const exponent = ((bits >>> 23) & 0xff) - 112
  const mantissa = bits & 0x7fffff
  if (exponent >= 31) return sign | 0x7c00
  // Too small for FP16's normal range: the leading 1 becomes part of the fraction.
  const isTiny = exponent <= 0
  const shift = isTiny ? 14 - exponent : 13
  if (shift > 24) return sign
  const fraction = isTiny ? mantissa | 0x800000 : mantissa
  const kept = fraction >>> shift
  const dropped = fraction & ((1 << shift) - 1)
  const half = 1 << (shift - 1)
  const roundsUp = dropped > half || (dropped === half && (kept & 1) === 1)
  return sign | ((isTiny ? 0 : exponent << 10) + kept + (roundsUp ? 1 : 0))
}

export const unpack8 = (packed: Uint8Array): Uint8Array<ArrayBuffer> => {
  const view = new DataView(packed.buffer, packed.byteOffset, packed.byteLength)
  const headerEnd = 4 + view.getUint32(0, true)
  const header: unknown = JSON.parse(new TextDecoder().decode(packed.subarray(4, headerEnd)))
  if (!isHeader(header)) throw new Error('This is not a pack8 file')
  const { size, tensors } = header
  let scaleAt = headerEnd
  let codeAt = scaleAt + 4 * tensors.reduce((sum, [, , , channels]) => sum + channels, 0)
  let restAt = codeAt + tensors.reduce((sum, [, count]) => sum + count, 0)
  const model = new Uint8Array(size)
  let position = 0
  const copyRest = (until: number): void => {
    model.set(packed.subarray(restAt, restAt + until - position), position)
    restAt += until - position
  }
  tensors.forEach(([offset, count, stride, channels]) => {
    copyRest(offset)
    position = offset + 2 * count
    // A channel only has 255 different weights, so each is worked out once and then looked up.
    const halves = new Uint16Array(channels * 256)
    for (let index = 0; index < channels; index++) {
      const scale = view.getFloat32(scaleAt + 4 * index, true)
      for (let code = -127; code <= 127; code++) halves[index * 256 + (code & 0xff)] = toHalf(code * scale)
    }
    scaleAt += 4 * channels
    // Written on its own first: a tensor can start at an odd byte, where a Uint16Array cannot.
    const weights = new Uint16Array(count)
    let channel = 0
    for (let i = 0; i < count; i += stride) {
      const table = channel * 256
      const end = Math.min(i + stride, count)
      for (let j = i; j < end; j++) weights[j] = halves[table + (packed[codeAt + j] ?? 0)] ?? 0
      channel = channel + 1 === channels ? 0 : channel + 1
    }
    codeAt += count
    model.set(new Uint8Array(weights.buffer), offset)
  })
  copyRest(size)
  return model
}
