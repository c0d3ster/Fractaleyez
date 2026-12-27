import { MaskError, MaskFailure } from './mask-error'
import { isMaskRequest, MaskRequest, MaskResponse } from './messages'
import type { PeopleModel } from './people-model'

export type Post = (message: MaskResponse, transfer?: Transferable[]) => void

type MaskService = {
  /** Downloads the model and starts it. */
  open: (filesUrl: string, post: Post) => Promise<PeopleModel>
  /** Only downloads it, ahead of time. */
  download?: (filesUrl: string, post: Post) => Promise<void>
}

/** Answers WorkerPersonMask from inside a worker, which sends one frame at a time, with whatever model `open` gives. */
export const serveMasks = ({ open, download }: MaskService): void => {
  let model: PeopleModel | null = null
  const post: Post = (message, transfer = []) => self.postMessage(message, { transfer })

  const handle = async (request: MaskRequest): Promise<void> => {
    if (request.type === 'download') {
      await download?.(request.filesUrl, post)
      return post({ type: 'downloaded' })
    }
    if (request.type === 'open') {
      model = await open(request.filesUrl, post)
      return post({ type: 'ready' })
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
}
