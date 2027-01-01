// The logo uploaded on the tour, in IndexedDB: an image is too big for localStorage. Two copies with lives of their own: the pending
// preset's (pendingPreset.ts), kept from the save step until it is in an account, and the one a reload puts back while the tour is on
// (tour/tourResume.ts).

const DB_NAME = 'fractaleyez-tour'
const STORE = 'files'
const LOGO_KEY = 'logo'
const RESUME_LOGO_KEY = 'resumeLogo'

const openDb = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
  const request = indexedDB.open(DB_NAME, 1)
  request.onupgradeneeded = () => request.result.createObjectStore(STORE)
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})

const run = async <T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode)
      const request = act(transaction.objectStore(STORE))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

export type LogoStore = {
  write: (logo: Blob) => Promise<void>
  read: () => Promise<Blob | null>
  clear: () => Promise<void>
}

/** All of these reject where the browser blocks IndexedDB. */
const storeAt = (key: string): LogoStore => ({
  write: async (logo) => {
    await run('readwrite', (store) => store.put(logo, key))
  },
  read: async () => {
    const stored = await run<unknown>('readonly', (store) => store.get(key))
    return stored instanceof Blob ? stored : null
  },
  clear: async () => {
    await run('readwrite', (store) => store.delete(key))
  },
})

/** The pending preset's logo. */
export const tourLogoStore = storeAt(LOGO_KEY)

/** The logo of a tour that is still on, for a reload. */
export const resumeLogoStore = storeAt(RESUME_LOGO_KEY)
