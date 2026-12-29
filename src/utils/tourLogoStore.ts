// The logo uploaded on the tour that belongs to the pending preset (pendingPreset.ts), in IndexedDB: an image is too big for localStorage.

const DB_NAME = 'fractaleyez-tour'
const STORE = 'files'
const LOGO_KEY = 'logo'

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

/** All of these reject where the browser blocks IndexedDB. */
export const tourLogoStore = {
  write: async (logo: Blob): Promise<void> => {
    await run('readwrite', (store) => store.put(logo, LOGO_KEY))
  },
  read: async (): Promise<Blob | null> => {
    const stored = await run<unknown>('readonly', (store) => store.get(LOGO_KEY))
    return stored instanceof Blob ? stored : null
  },
  clear: async (): Promise<void> => {
    await run('readwrite', (store) => store.delete(LOGO_KEY))
  },
}
