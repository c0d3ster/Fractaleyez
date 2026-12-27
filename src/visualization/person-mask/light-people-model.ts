// MediaPipe Selfie Segmentation on the processor, for phones: it runs in the light worker only, since importing it pulls in ONNX Runtime.
// The visuals keep the GPU to themselves, and no WebGPU is needed.
import * as ort from 'onnxruntime-web/wasm'

import { LIGHT_MODEL_BYTES, LIGHT_RUNTIME_BYTES } from '../../config/lightPeopleModel.config'
import { downloadFile } from './download'
import { LIGHT_INPUT_SIZE, peopleFromLikelihood, toLightInput } from './light-mask'
import { MaskError } from './mask-error'
import type { PeopleModel } from './people-model'
import { throttled } from './throttled'

const MODEL_URL = new URL('./selfie-segmentation.onnx', import.meta.url)
const RUNTIME_URL = new URL('onnxruntime-web/ort-wasm-simd-threaded.wasm', import.meta.url)

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export const openLightModel = async (onProgress: (bytesSoFar: number, total: number) => void): Promise<PeopleModel> => {
  const size = LIGHT_INPUT_SIZE
  const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })
  if (!context) throw new MaskError('worker', 'This browser cannot read image pixels in a worker')
  context.imageSmoothingQuality = 'medium'

  const report = throttled(onProgress)
  let loaded = 0
  const count = (bytes: number): void => {
    loaded += bytes
    report(loaded, LIGHT_MODEL_BYTES + LIGHT_RUNTIME_BYTES)
  }
  const [model, runtime] = await Promise.all([downloadFile(MODEL_URL.href, LIGHT_MODEL_BYTES, count), downloadFile(RUNTIME_URL.href, LIGHT_RUNTIME_BYTES, count)])

  ort.env.logLevel = 'error'
  ort.env.wasm.wasmBinary = runtime
  // More threads need headers the site doesn't send.
  ort.env.wasm.numThreads = 1
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], logSeverityLevel: 3 }).catch((error: unknown) => {
    throw new MaskError('model', `The light model did not start: ${messageOf(error)}`)
  })
  const [inputName = 'input'] = session.inputNames
  const [outputName = 'output'] = session.outputNames

  return {
    findPeople: async (frame) => {
      context.drawImage(frame, 0, 0, size, size)
      const input = new ort.Tensor('float32', toLightInput(context.getImageData(0, 0, size, size).data), [1, 3, size, size])
      const output = (await session.run({ [inputName]: input }))[outputName]
      if (!output || !(output.data instanceof Float32Array)) throw new Error('The light model gave no mask')
      return peopleFromLikelihood(output.data)
    },
  }
}
