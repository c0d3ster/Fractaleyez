import type { AnalyseReply, AnalyseRequest } from './analyseWorker'
import type { LabSessionFile } from './sessionFile'

/** analyseTrack in a worker of its own. */
export const analyseInWorker = async (request: AnalyseRequest): Promise<LabSessionFile> => new Promise((resolve, reject) => {
  const worker = new Worker(new URL('./analyseWorker.ts', import.meta.url), { type: 'module' })
  worker.addEventListener('message', ({ data }: MessageEvent<AnalyseReply>) => {
    worker.terminate()
    if ('session' in data) resolve(data.session)
    else reject(new Error(data.error))
  })
  worker.addEventListener('error', ({ message }) => {
    worker.terminate()
    reject(new Error(`The analysis failed: ${message}`))
  })
  worker.postMessage(request)
})
