import { readFileSync, statSync } from 'node:fs'

import * as ort from 'onnxruntime-web/wasm'
import { describe, expect, it } from 'vitest'

import { LIGHT_MODEL_BYTES, LIGHT_RUNTIME_BYTES } from '../../config/lightPeopleModel.config'
import { LIGHT_INPUT_SIZE, peopleFromLikelihood } from './light-mask'

const MODEL = 'src/visualization/person-mask/selfie-segmentation.onnx'
const RUNTIME = 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm'

describe('the light people model', () => {
  it('has files of the sizes the download expects', () => {
    expect(statSync(MODEL).size).toBe(LIGHT_MODEL_BYTES)
    expect(statSync(RUNTIME).size, 'onnxruntime-web was updated: change LIGHT_RUNTIME_BYTES').toBe(LIGHT_RUNTIME_BYTES)
  })

  it('runs on the runtime the app has, and sees nobody in a blank picture', async () => {
    ort.env.wasm.numThreads = 1
    const session = await ort.InferenceSession.create(readFileSync(MODEL), { executionProviders: ['wasm'], logSeverityLevel: 3 })
    const size = LIGHT_INPUT_SIZE
    const input = new ort.Tensor('float32', new Float32Array(3 * size * size).fill(0.5), [1, 3, size, size])
    const output = (await session.run({ [session.inputNames[0] ?? '']: input }))[session.outputNames[0] ?? '']
    expect(output?.dims).toEqual([1, 1, size, size])
    expect(peopleFromLikelihood(output?.data as Float32Array).people).toEqual([])
  })
})
