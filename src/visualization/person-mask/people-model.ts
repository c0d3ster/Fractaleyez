// RF-DETR Seg Nano on WebGPU, ported from browser-vision-bench (src/worker/onnx.ts). Runs in the worker only: importing it pulls in ONNX Runtime.
import * as ort from 'onnxruntime-web/webgpu'

import { hostedFileUrl, PEOPLE_MODEL_FILES } from '../../config/peopleModel.config'
import { decode, PERSON } from './decode'
import { downloadFile } from './download'
import { MaskError } from './mask-error'
import { Mask, maskFromGrids } from './masks'
import { preprocess } from './preprocess'

const INPUT_SIZE = 312
/** How sure the model must be that it sees a person (docs/prd/people-regions.md, Model). */
const CUTOFF = 0.3
const PROGRESS_MS = 100
const SESSION_OPTIONS: ort.InferenceSession.SessionOptions = {
  // Only one provider is named, so the runtime fails instead of quietly moving the whole model to the CPU.
  executionProviders: ['webgpu'],
  // Errors only. Every start logs dozens of harmless warnings otherwise, which `ort.env.logLevel` does not stop.
  logSeverityLevel: 3,
}

export type PeopleModel = { findPeople: (frame: VideoFrame) => Promise<Mask> }

type OpenOptions = {
  filesUrl: string
  onProgress: (loaded: number, total: number) => void
  /** The GPU was reset or taken away: the model is of no more use. */
  onLost: (message: string) => void
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

/** Checked before anything is downloaded. */
const checkGpu = async (): Promise<void> => {
  if (!('gpu' in navigator)) throw new MaskError('no-webgpu', 'This browser has no WebGPU')
  // The same preference ONNX Runtime makes its device with, so on two GPUs the one checked is the one that runs the model.
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
  if (!adapter) throw new MaskError('no-adapter', 'WebGPU found no GPU to use')
  if (!adapter.features.has('shader-f16')) throw new MaskError('no-shader-f16', 'This GPU has no 16-bit shaders (shader-f16)')
}

const download = async (filesUrl: string, onProgress: OpenOptions['onProgress']): Promise<{ model: Uint8Array; wasm: Uint8Array }> => {
  const { model, ortWasm } = PEOPLE_MODEL_FILES
  const total = model.size + ortWasm.size
  let loaded = 0
  let reportedAt = 0
  const onBytes = (bytes: number): void => {
    loaded += bytes
    const now = performance.now()
    if (loaded < total && now - reportedAt < PROGRESS_MS) return
    reportedAt = now
    onProgress(loaded, total)
  }
  const [modelFile, wasmFile] = await Promise.all([model, ortWasm].map((file) => downloadFile(hostedFileUrl(filesUrl, file), file.size, onBytes)))
  if (!modelFile || !wasmFile) throw new MaskError('download', 'A file is missing')
  return { model: modelFile, wasm: wasmFile }
}

const outputOf = (outputs: ort.InferenceSession.ReturnType, name: string): { data: Float32Array; dims: readonly number[] } => {
  const output = outputs[name]
  if (!output || !(output.data instanceof Float32Array)) throw new Error(`The model gave no ${name}`)
  return { data: output.data, dims: output.dims }
}

export const openPeopleModel = async ({ filesUrl, onProgress, onLost }: OpenOptions): Promise<PeopleModel> => {
  await checkGpu()
  const files = await download(filesUrl, onProgress)
  // Reading pixels back is what this canvas is for, so it stays in normal memory instead of on the GPU.
  const context = new OffscreenCanvas(INPUT_SIZE, INPUT_SIZE).getContext('2d', { willReadFrequently: true })
  if (!context) throw new MaskError('worker', 'This browser cannot read image pixels in a worker')
  context.imageSmoothingQuality = 'medium'

  ort.env.logLevel = 'error'
  // The .wasm is handed over instead of fetched by the runtime, so its download is counted and checked like the model's.
  ort.env.wasm.wasmBinary = files.wasm
  ort.env.wasm.wasmPaths = { mjs: hostedFileUrl(filesUrl, PEOPLE_MODEL_FILES.ortModule) }
  const session = await ort.InferenceSession.create(files.model, SESSION_OPTIONS).catch((error: unknown) => {
    throw new MaskError('model', `The model did not start: ${messageOf(error)}`)
  })
  // Typed as a promise, but this build puts the device itself there. Awaiting takes either.
  const { lost } = await ort.env.webgpu.device
  void lost.then(({ message }) => onLost(message || 'The GPU was reset'))

  const run = async (width: number, height: number): Promise<Mask> => {
    const input = new ort.Tensor('float32', preprocess(context.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE), INPUT_SIZE), [1, 3, INPUT_SIZE, INPUT_SIZE])
    const [inputName = 'input'] = session.inputNames
    const outputs = await session.run({ [inputName]: input })
    const people = decode({ boxes: outputOf(outputs, 'dets').data, logits: outputOf(outputs, 'labels').data, width, height, threshold: CUTOFF })
      .filter(({ classId }) => classId === PERSON)
    const { data, dims } = outputOf(outputs, 'masks')
    const [, , gridHeight = 0, gridWidth = 0] = dims
    return maskFromGrids(people, data, gridWidth, gridHeight)
  }

  // The first run compiles the shaders, which can take seconds: done here, a live frame never waits for it.
  await run(INPUT_SIZE, INPUT_SIZE).catch((error: unknown) => {
    throw new MaskError('model', `The model did not run: ${messageOf(error)}`)
  })

  return {
    findPeople: (frame) => {
      context.drawImage(frame, 0, 0, INPUT_SIZE, INPUT_SIZE)
      return run(frame.displayWidth, frame.displayHeight)
    },
  }
}
