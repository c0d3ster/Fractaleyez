import type { TourSnapshot } from './tourController'

export type TourLogoDeps = {
  getTour: () => TourSnapshot
  /** Keeps the image past a reload. */
  write: (logo: Blob) => Promise<void>
  createUrl: (logo: Blob) => string
}

/**
 * The one logo a visitor without an account may upload on a tour, during its Logo step. It shows from an address that only lasts for this
 * page; the image itself is kept in this browser (utils/tourLogoStore.ts) until there is an account to upload it to.
 */
export class TourLogo {
  private readonly listeners = new Set<() => void>()
  private usedRun: number | null = null
  private url: string | null = null

  constructor(private readonly deps: TourLogoDeps) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** The address of the logo uploaded on this page, or null. */
  getUrl = (): string | null => this.url

  /** Whether one can be uploaded right now. */
  isOpen = (): boolean => {
    const { status, step, run } = this.deps.getTour()
    return status === 'active' && step.id === 'logo' && run !== this.usedRun
  }

  /** Takes the tour's upload: converts the image, keeps it and returns its address. One that fails can be tried again. */
  upload = async (convert: () => Promise<Blob>): Promise<string> => {
    if (!this.isOpen()) throw new Error('The tour takes one logo, on its Logo step')
    const { usedRun } = this
    this.usedRun = this.deps.getTour().run
    this.tell()
    try {
      const logo = await convert()
      // Blocked storage only loses it on a reload.
      await this.deps.write(logo).catch((error: unknown) => console.error('Could not keep the tour logo:', error))
      // An earlier one is not revoked: the live look may still use it.
      this.url = this.deps.createUrl(logo)
      return this.url
    } catch (error) {
      this.usedRun = usedRun
      throw error
    } finally {
      this.tell()
    }
  }

  private tell = (): void => [...this.listeners].forEach((listener) => listener())
}
