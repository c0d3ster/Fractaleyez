// The light people model, for phones: MediaPipe Selfie Segmentation, and the ONNX Runtime build that runs it on the processor. Both are part
// of the build (webpack puts them in public/people-model/), unlike the large model's files (peopleModel.config.ts, docs/people-model.md).

/** Bytes, which the download's progress goes by. A test checks them against the files. */
export const LIGHT_MODEL_BYTES = 436_725
export const LIGHT_RUNTIME_BYTES = 14_848_852
