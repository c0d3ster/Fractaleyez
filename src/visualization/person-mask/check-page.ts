// The dev server's /person-mask-check page: runs one photo through the mask worker and tints the people like browser-vision-bench does, to
// compare the two by eye (docs/people-model.md). `?hosted` uses the files in the R2 bucket instead of the dev server's local ones, and
// `?photo=<address>` starts with that photo.
import * as THREE from 'three'

import { markedShare } from './masks'
import { WorkerPersonMask } from './worker-person-mask'

const TINT = [143, 123, 255] as const
const TINT_ALPHA = 170
// The mask values the tint fades in between: 24 steps either side of the outline.
const [TINT_FROM, TINT_TO] = [104, 152] as const

const params = new URLSearchParams(window.location.search)
const source = new WorkerPersonMask(params.has('hosted') ? undefined : `${window.location.origin}/people-model-files`)

const picker = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' })
const status = document.createElement('p')
const canvas = document.createElement('canvas')
canvas.style.maxWidth = '100%'
document.body.append(picker, status, canvas)

const nextFrame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve))

const describeState = (): string => {
  const state = source.getState()
  if (state.status === 'failed') return `Failed (${state.reason}): ${state.message}`
  if (state.status !== 'loading') return state.status
  if (state.total > 0 && state.loaded === state.total) return 'Starting the model'
  return `Downloading: ${(state.loaded / 1e6).toFixed(0)} of ${(state.total / 1e6).toFixed(0)} MB`
}

const drawMask = (context: CanvasRenderingContext2D, data: Uint8Array, width: number, height: number): void => {
  const image = new ImageData(width, height)
  data.forEach((value, i) => {
    const alpha = Math.max(0, Math.min(1, (value - TINT_FROM) / (TINT_TO - TINT_FROM)))
    image.data.set([...TINT, alpha * TINT_ALPHA], i * 4)
  })
  const small = new OffscreenCanvas(width, height)
  small.getContext('2d')?.putImageData(image, 0, 0)
  context.drawImage(small, 0, 0, context.canvas.width, context.canvas.height)
}

const check = async (photo: ImageBitmap): Promise<void> => {
  source.start()
  // Drops the last photo's mask, and the one still being made if there is one.
  source.update(null, 0)
  let last = performance.now()
  while (!source.getLatest() && source.getState().status !== 'failed') {
    const now = await nextFrame()
    source.update(photo, Math.max(0, now - last))
    last = now
    status.textContent = describeState()
  }
  const latest = source.getLatest()
  const context = canvas.getContext('2d')
  if (!latest || !context) return
  canvas.width = photo.width
  canvas.height = photo.height
  context.drawImage(photo, 0, 0)
  if (!(latest.mask instanceof THREE.DataTexture)) return
  const { data, width, height } = latest.mask.image
  if (!(data instanceof Uint8Array)) return
  drawMask(context, data, width, height)
  status.textContent = `People cover ${(markedShare(data) * 100).toFixed(1)}% of the photo (mask ${width}x${height})`
}

const showError = (error: unknown): void => {
  status.textContent = String(error)
}

picker.addEventListener('change', () => {
  const file = picker.files?.[0]
  if (file) createImageBitmap(file).then(check).catch(showError)
})

const photoUrl = params.get('photo')
if (photoUrl) fetch(photoUrl).then((response) => response.blob()).then((photo) => createImageBitmap(photo)).then(check).catch(showError)
