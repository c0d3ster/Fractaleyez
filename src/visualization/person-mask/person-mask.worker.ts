import { loadModelFiles } from './model-cache'
import { openPeopleModel } from './people-model'
import { serveMasks } from './serve-masks'
import { throttled } from './throttled'

// Finds the people in camera frames off the main thread, with the large model on the GPU.
serveMasks({
  open: (filesUrl, post) => openPeopleModel({
    filesUrl,
    onProgress: (loaded, total) => post({ type: 'progress', loaded, total }),
    onLost: (message) => post({ type: 'failed', reason: 'device-lost', message }),
  }),
  // The GPU is not checked here, in the middle of someone's first look (see checkGpu).
  download: async (filesUrl, post) => {
    await loadModelFiles(filesUrl, throttled((loaded, total) => post({ type: 'progress', loaded, total })), 'low')
  },
})
