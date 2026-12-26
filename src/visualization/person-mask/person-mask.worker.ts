import { MaskError, MaskFailure } from './mask-error'
import { isMaskRequest, MaskRequest, MaskResponse } from './messages'
import { loadModelFiles } from './model-cache'
import { openPeopleModel, PeopleModel, throttled } from './people-model'

// Finds the people in camera frames off the main thread (see WorkerPersonMask, which sends one frame at a time).
let model: PeopleModel | null = null

const post = (message: MaskResponse, transfer: Transferable[] = []): void => self.postMessage(message, { transfer })

const handle = async (request: MaskRequest): Promise<void> => {
  if (request.type === 'download') {
    // The GPU is not checked here, in the middle of someone's first look (see checkGpu).
    await loadModelFiles(request.filesUrl, throttled((loaded, total) => post({ type: 'progress', loaded, total })), 'low')
    post({ type: 'downloaded' })
    return
  }
  if (request.type === 'open') {
    model = await openPeopleModel({
      filesUrl: request.filesUrl,
      onProgress: (loaded, total) => post({ type: 'progress', loaded, total }),
      onLost: (message) => post({ type: 'failed', reason: 'device-lost', message }),
    })
    post({ type: 'ready' })
    return
  }
  if (!model) throw new MaskError('worker', 'A frame came before the model was ready')
  const { frame } = request
  const { mask, people } = await model.findPeople(frame)
  post({ type: 'mask', frame, mask, people }, [frame, mask.data.buffer, ...people.map(({ cells }) => cells.data.buffer)])
}

self.onmessage = ({ data }: MessageEvent<unknown>): void => {
  if (!isMaskRequest(data)) return
  handle(data).catch((error: unknown) => {
    const reason: MaskFailure = error instanceof MaskError ? error.reason : 'model'
    post({ type: 'failed', reason, message: error instanceof Error ? error.message : String(error) })
  })
}
