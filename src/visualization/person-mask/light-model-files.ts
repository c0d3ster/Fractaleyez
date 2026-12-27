/** The light model and the runtime that starts it, as webpack names them in public/people-model/. */
export const LIGHT_MODEL_URL = new URL('./selfie-segmentation.onnx', import.meta.url)
export const LIGHT_RUNTIME_URL = new URL('onnxruntime-web/ort-wasm-simd-threaded.wasm', import.meta.url)
