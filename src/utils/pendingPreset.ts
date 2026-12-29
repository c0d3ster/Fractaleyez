// The look made on the tour, kept in this browser until there is an account to save it to: a sign-up through Google leaves the page and
// comes back to a new one, and an abandoned one can be picked up at the next sign-in.
export const PENDING_PRESET_KEY = 'pendingPreset'

/** How long after "Create account and save" a sign-in still counts as its end. A later one gets the eye's offer instead. */
export const SIGN_UP_WINDOW_MS = 30 * 60 * 1000

export type PendingPreset = {
  /** When it was kept, which also tells it from a later one. */
  keptAt: number
  name: string
  /** As presets store it (config/storedConfig.ts). */
  config: Record<string, unknown>
  /** Made on the tour, so it is saved with the account's tour allowance. */
  tourSave: true
  /** The preset the look started from, for the server's check of a premium one. */
  sourcePresetId?: string
  /** Its logo was uploaded on the tour and is still only on this device (tourLogoStore.ts); the config has none until it is uploaded. */
  hasLogo: boolean
  /** When the visitor went to sign up to save it. */
  signUpAt?: number
  /** They asked for the plans, which show once they are signed in. */
  wantsPlans?: boolean
  /** The tour was on its save step: once it is saved the eye bows out, also on the page a sign-up comes back to. */
  bowsOut?: boolean
  /** The account made for it was reported, so trying the save again doesn't report it twice. */
  isAccountTracked?: boolean
}

export type SavedAnswer = { id: string; name: string; updatedAt?: string | null; isOwn?: boolean }

/** The last one saved, as it was sent, and what the server answered: for another tab that was about to save it too. */
export type SavedPending = { pending: PendingPreset; saved: SavedAnswer }

const SAVED_PRESET_KEY = 'savedPendingPreset'

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Null for anything that isn't a pending preset. */
export const parsePendingPreset = (raw: string | null): PendingPreset | null => {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return null
    const { keptAt, name, config, tourSave, sourcePresetId, hasLogo, signUpAt, wantsPlans, bowsOut, isAccountTracked } = parsed
    if (typeof keptAt !== 'number' || typeof name !== 'string' || !name || !isRecord(config) || tourSave !== true) return null
    return {
      keptAt,
      name,
      config,
      tourSave,
      hasLogo: hasLogo === true,
      ...(typeof sourcePresetId === 'string' && { sourcePresetId }),
      ...(typeof signUpAt === 'number' && { signUpAt }),
      ...(wantsPlans === true && { wantsPlans }),
      ...(bowsOut === true && { bowsOut }),
      ...(isAccountTracked === true && { isAccountTracked }),
    }
  } catch {
    return null
  }
}

/** Whether a sign-in now is the one the visitor left the save step for, so it is saved without asking again. */
export const isSigningUp = ({ signUpAt }: PendingPreset, now: number = Date.now()): boolean =>
  signUpAt !== undefined && now - signUpAt >= 0 && now - signUpAt < SIGN_UP_WINDOW_MS

// Storage can be missing or throw (private mode, blocked site data).
const browserStorage = (): StorageLike | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

/** The one pending preset. Where storage is blocked it lasts as long as the page, enough for a sign-up that doesn't leave it. */
export class PendingPresetStore {
  private readonly listeners = new Set<() => void>()
  private memory: string | null = null
  private last: { raw: string | null; pending: PendingPreset | null } = { raw: null, pending: null }

  constructor(private readonly storage: StorageLike | null) {}

  /** The same object until it changes, here or in another tab. */
  read = (): PendingPreset | null => {
    const raw = this.readRaw()
    if (raw !== this.last.raw) this.last = { raw, pending: parsePendingPreset(raw) }
    return this.last.pending
  }

  /** Takes the place of an earlier one. */
  write = (pending: PendingPreset): void => {
    const raw = JSON.stringify(pending)
    this.memory = null
    try {
      if (!this.storage) throw new Error('No storage')
      this.storage.setItem(PENDING_PRESET_KEY, raw)
    } catch {
      this.memory = raw
    }
    this.tell()
  }

  /** Changes the one kept at `keptAt`, unless it is gone or a later one took its place. */
  update = (keptAt: number, changes: Partial<Omit<PendingPreset, 'keptAt'>>): void => {
    const pending = this.read()
    if (pending?.keptAt === keptAt) this.write({ ...pending, ...changes })
  }

  /** Forgets the one kept at `keptAt`, and only that one. */
  clear = (keptAt: number): void => {
    if (this.read()?.keptAt !== keptAt) return
    this.memory = null
    try {
      this.storage?.removeItem(PENDING_PRESET_KEY)
    } catch {
      // Blocked storage never held it.
    }
    this.tell()
  }

  noteSaved = (record: SavedPending): void => {
    try {
      this.storage?.setItem(SAVED_PRESET_KEY, JSON.stringify(record))
    } catch {
      // Blocked storage is not shared with another tab either.
    }
  }

  /** The record of the one kept at `keptAt`, or null. */
  readSaved = (keptAt: number): SavedPending | null => {
    try {
      const parsed: unknown = JSON.parse(this.storage?.getItem(SAVED_PRESET_KEY) ?? 'null')
      if (!isRecord(parsed) || !isRecord(parsed.saved)) return null
      const pending = parsePendingPreset(JSON.stringify(parsed.pending))
      const { id, name, updatedAt, isOwn } = parsed.saved
      if (pending?.keptAt !== keptAt || typeof id !== 'string' || typeof name !== 'string') return null
      return {
        pending,
        saved: { id, name, ...(typeof updatedAt === 'string' && { updatedAt }), ...(typeof isOwn === 'boolean' && { isOwn }) },
      }
    } catch {
      return null
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** Something changed, also when another tab says so. */
  tell = (): void => [...this.listeners].forEach((listener) => listener())

  private readRaw = (): string | null => {
    if (this.memory !== null) return this.memory
    try {
      return this.storage?.getItem(PENDING_PRESET_KEY) ?? null
    } catch {
      return null
    }
  }
}

export const pendingPreset = new PendingPresetStore(browserStorage())

if (typeof window !== 'undefined') {
  window.addEventListener('storage', ({ key }) => {
    if (key === PENDING_PRESET_KEY || key === null) pendingPreset.tell()
  })
}
