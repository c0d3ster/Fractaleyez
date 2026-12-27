import { openLightModel } from './light-people-model'
import { serveMasks } from './serve-masks'

// The same as person-mask.worker.ts, with the light model on the processor (phones).
serveMasks({ open: (_, post) => openLightModel((loaded, total) => post({ type: 'progress', loaded, total })) })
