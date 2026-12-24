import { MaskError } from './mask-error'

/** Downloads a file of a known size, calling `onBytes` with each piece's size. Anything but that file is a `download` failure. */
export const downloadFile = async (url: string, size: number, onBytes: (bytes: number) => void, priority: RequestPriority = 'auto'): Promise<Uint8Array<ArrayBuffer>> => {
  const name = url.slice(url.lastIndexOf('/') + 1)
  const fail = (problem: string): MaskError => new MaskError('download', `Could not download ${name}: ${problem}`)
  const response = await fetch(url, { priority }).catch((error: unknown) => {
    throw fail(error instanceof Error ? error.message : String(error))
  })
  if (!response.ok) throw fail(`HTTP ${response.status}`)
  // Some servers answer a missing file with a page.
  if (response.headers.get('content-type')?.includes('text/html')) throw fail('got a web page instead')
  if (!response.body) throw fail('the answer was empty')
  const file = new Uint8Array(size)
  const reader = response.body.getReader()
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read().catch((error: unknown) => {
      throw fail(error instanceof Error ? error.message : String(error))
    })
    if (done) break
    if (loaded + value.length > size) throw fail(`it is larger than ${size} bytes`)
    file.set(value, loaded)
    loaded += value.length
    onBytes(value.length)
  }
  if (loaded !== size) throw fail(`got ${loaded} of ${size} bytes`)
  return file
}
