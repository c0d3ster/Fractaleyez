import { MaskError } from './mask-error'

/**
 * Throws a MaskError where the people model cannot run. Asking for the GPU holds up every drawn frame for about 100 ms, so it is only done
 * once someone wants a region.
 */
export const checkGpu = async (): Promise<void> => {
  if (!('gpu' in navigator)) throw new MaskError('no-webgpu', 'This browser has no WebGPU')
  // The same preference ONNX Runtime makes its device with, so on two GPUs the one checked is the one that runs the model.
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
  if (!adapter) throw new MaskError('no-adapter', 'WebGPU found no GPU to use')
  if (!adapter.features.has('shader-f16')) throw new MaskError('no-shader-f16', 'This GPU has no 16-bit shaders (shader-f16)')
}
