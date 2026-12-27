import { LIGHT_MODEL_URL, LIGHT_RUNTIME_URL } from './light-model-files'
import { isMetered } from './model-preload'

/**
 * Downloads the light model's files into the browser's own cache, where the worker finds them. Resolves when it has ended; a failure is
 * quiet, since the worker downloads what is missing.
 */
export const preloadLightModel = async (): Promise<void> => {
  if (isMetered(navigator.connection)) return
  await Promise.allSettled([LIGHT_MODEL_URL, LIGHT_RUNTIME_URL].map(async (url) => {
    const response = await fetch(url, { priority: 'low' })
    await response.blob()
  }))
}
