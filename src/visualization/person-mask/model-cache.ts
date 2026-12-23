// Keeps the model and the runtime files that start it in the browser's Cache Storage, so a region can be turned on with no network once they
// were downloaded before. Used by the page and the worker, with no service worker, like the sprites (src/utils/spriteCache.ts).
import { HostedFile, hostedFileUrl, MODEL_VERSION, ORT_VERSION, PEOPLE_MODEL_FILES } from '../../config/peopleModel.config'
import { downloadFile } from './download'

const NAME_PREFIX = 'fractaleyez-people-model-'
/** One cache per version of the files. */
export const MODEL_CACHE_NAME = `${NAME_PREFIX}${MODEL_VERSION}-${ORT_VERSION}`

const { model, ortWasm, ortModule } = PEOPLE_MODEL_FILES
const FILES = [model, ortWasm, ortModule] as const
const TOTAL_BYTES = FILES.reduce((sum, { size }) => sum + size, 0)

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

const readFile = async (cache: Cache | null, url: string, { size, sha256 }: HostedFile): Promise<FileBytes | null> => {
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
const storeFile = async (cache: Cache | null, url: string, { sha256, contentType }: HostedFile, bytes: FileBytes): Promise<void> => {
  if (!cache) return
  try {
    if (await hasHash(bytes, sha256)) await cache.put(url, new Response(bytes, { headers: { 'content-type': contentType } }))
  } catch (error) {
    console.warn('The people model could not be kept for offline use', error)
  }
}

/** The files from the cache, and from the network where they are not in it. They are stored by the time this is done. */
export const loadModelFiles = async (filesUrl: string, onProgress: (bytesSoFar: number, total: number) => void): Promise<ModelFiles> => {
  const cache = await openCache()
  // Before the new files come, which may need the room.
  if (cache) await dropOldVersions().catch(() => undefined)
  let loaded = 0
  const load = async (file: HostedFile): Promise<() => Promise<FileBytes>> => {
    const url = hostedFileUrl(filesUrl, file)
    const cached = await readFile(cache, url, file)
    if (cached) {
      loaded += file.size
      return async () => cached
    }
    return async () => {
      const bytes = await downloadFile(url, file.size, (count) => {
        loaded += count
        onProgress(loaded, TOTAL_BYTES)
      })
      await storeFile(cache, url, file, bytes)
      return bytes
    }
  }
  const [getModel, getWasm, getModule] = await Promise.all([load(model), load(ortWasm), load(ortModule)])
  onProgress(loaded, TOTAL_BYTES)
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
