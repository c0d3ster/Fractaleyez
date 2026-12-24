// Keeps the model and the runtime files that start it in the browser's Cache Storage, so a region can be turned on with no network once they
// were downloaded before. Used by the page and the worker, with no service worker, like the sprites (src/utils/spriteCache.ts).
import { HostedFile, hostedFileUrl, MODEL_VERSION, ORT_VERSION, PEOPLE_MODEL_FILES } from '../../config/peopleModel.config'
import { downloadFile } from './download'
import { MaskError } from './mask-error'
import { unpack8 } from './pack8'

const NAME_PREFIX = 'fractaleyez-people-model-'
/** One cache per version of the files. */
export const MODEL_CACHE_NAME = `${NAME_PREFIX}${MODEL_VERSION}-${ORT_VERSION}`

const { model, ortWasm, ortModule } = PEOPLE_MODEL_FILES
const FILES = [model, ortWasm, ortModule] as const
const networkBytes = ({ size, transferSize = size }: HostedFile): number => transferSize
const TOTAL_BYTES = FILES.reduce((sum, file) => sum + networkBytes(file), 0)

type Pinned = Pick<HostedFile, 'size' | 'sha256'>
/** What is kept and handed over: a packed file is unpacked once, when it is downloaded, and not on every start. */
const keptAs = (file: HostedFile): Pinned => file.unpacked ?? file

type FileBytes = Uint8Array<ArrayBuffer>
export type ModelFiles = { model: FileBytes; ortWasm: FileBytes; ortModule: FileBytes }

/** Cache Storage is missing or throws in some private windows and on plain HTTP: the files are then downloaded each time. */
const openCache = async (): Promise<Cache | null> => {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(MODEL_CACHE_NAME)
  } catch {
    return null
  }
}

const dropOldVersions = async (): Promise<void> => {
  const names = await caches.keys()
  await Promise.all(names.filter((name) => name.startsWith(NAME_PREFIX) && name !== MODEL_CACHE_NAME).map((name) => caches.delete(name)))
}

const hasHash = async (bytes: FileBytes, sha256: string): Promise<boolean> => {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('') === sha256
}

const readFile = async (cache: Cache | null, url: string, { size, sha256 }: Pinned): Promise<FileBytes | null> => {
  try {
    const stored = await cache?.match(url)
    if (!stored) return null
    const bytes = new Uint8Array(await stored.arrayBuffer())
    // A damaged copy of the right size would stop the model from starting on every visit, so it counts as missing.
    return bytes.length === size && (await hasHash(bytes, sha256)) ? bytes : null
  } catch {
    return null
  }
}

/** Stores a whole file, and only the right one: a bad copy would be used on every later visit. A full disk only costs the offline use. */
const storeFile = async (cache: Cache | null, url: string, file: HostedFile, bytes: FileBytes): Promise<void> => {
  if (!cache) return
  try {
    if (await hasHash(bytes, keptAs(file).sha256)) await cache.put(url, new Response(bytes, { headers: { 'content-type': file.contentType } }))
  } catch (error) {
    console.warn('The people model could not be kept for offline use', error)
  }
}

const unpack = (file: HostedFile, bytes: FileBytes): FileBytes => {
  if (!file.unpacked) return bytes
  try {
    return unpack8(bytes)
  } catch (error) {
    throw new MaskError('download', `The model file could not be unpacked: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** The files from the cache, and from the network where they are not in it. They are stored by the time this is done. */
export const loadModelFiles = async (filesUrl: string, onProgress: (bytesSoFar: number, total: number) => void, priority?: RequestPriority): Promise<ModelFiles> => {
  const cache = await openCache()
  // Before the new files come, which may need the room.
  if (cache) await dropOldVersions().catch(() => undefined)
  // In bytes over the network, so a compressed file does not rush the progress ahead. Each file ends on its exact count.
  const loadedOf = new Map<HostedFile, number>()
  const loaded = (): number => [...loadedOf].reduce((sum, [file, bytes]) => sum + (bytes / file.size) * networkBytes(file), 0)
  const load = async (file: HostedFile): Promise<() => Promise<FileBytes>> => {
    const url = hostedFileUrl(filesUrl, file)
    const cached = await readFile(cache, url, keptAs(file))
    if (cached) {
      loadedOf.set(file, file.size)
      return async () => cached
    }
    return async () => {
      const downloaded = await downloadFile(url, file.size, (count) => {
        loadedOf.set(file, (loadedOf.get(file) ?? 0) + count)
        onProgress(loaded(), TOTAL_BYTES)
      }, priority)
      const bytes = unpack(file, downloaded)
      await storeFile(cache, url, file, bytes)
      return bytes
    }
  }
  const [getModel, getWasm, getModule] = await Promise.all([load(model), load(ortWasm), load(ortModule)])
  onProgress(loaded(), TOTAL_BYTES)
  const [modelBytes, wasmBytes, moduleBytes] = await Promise.all([getModel(), getWasm(), getModule()])
  return { model: modelBytes, ortWasm: wasmBytes, ortModule: moduleBytes }
}

/** Whether every file is here, so a region can start with no network. Creates and requests nothing. */
export const isModelCached = async (filesUrl: string): Promise<boolean> => {
  try {
    if (typeof caches === 'undefined' || !(await caches.has(MODEL_CACHE_NAME))) return false
    const cache = await caches.open(MODEL_CACHE_NAME)
    const found = await Promise.all(FILES.map((file) => cache.match(hostedFileUrl(filesUrl, file))))
    return found.every(Boolean)
  } catch {
    return false
  }
}
