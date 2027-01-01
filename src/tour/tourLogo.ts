import type { TourSnapshot } from './tourController'

export type TourLogoDeps = {
  getTour: () => TourSnapshot
  createUrl: (logo: Blob) => string
}

/**
 * The one logo a visitor without an account may upload on a tour, during its Logo step. It shows from an address that only lasts for this
 * page, so the image itself is kept too (utils/tourLogoStore.ts): for a reload while the tour is on (tour.ts), and by the save step with
 * the pending preset.
 */
export class TourLogo {
  private readonly listeners = new Set<() => void>()
  private usedRun: number | null = null
  private url: string | null = null
  private readonly images = new Map<string, Blob>()

  constructor(private readonly deps: TourLogoDeps) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** The address of the logo uploaded on this page, or null. */
  getUrl = (): string | null => this.url

  /** The image behind an address from here, also an earlier tour's, or null for any other address. */
  getImage = (url: string | undefined): Blob | null => (url === undefined ? null : this.images.get(url) ?? null)

  /** Whether one can be uploaded right now. */
  isOpen = (): boolean => {
    const { status, step, run } = this.deps.getTour()
    return status === 'active' && step.id === 'logo' && run !== this.usedRun
  }

  /** Takes the tour's upload: converts the image and returns its address. One that fails can be tried again. */
  upload = async (convert: () => Promise<Blob>): Promise<string> => {
    if (!this.isOpen()) throw new Error('The tour takes one logo, on its Logo step')
    const { usedRun } = this
    this.usedRun = this.deps.getTour().run
    this.tell()
    try {
      const logo = await convert()
      // An earlier one is not revoked: the live look may still use it.
      this.url = this.deps.createUrl(logo)
      this.images.set(this.url, logo)
      return this.url
    } catch (error) {
      this.usedRun = usedRun
      throw error
    } finally {
      this.tell()
    }
  }

  /** Takes back the logo of a tour that a reload cut off, at the address the page booted with. It is the one logo of the tour's `run`. */
  adopt = (url: string, logo: Blob, run: number): void => {
    this.url = url
    this.images.set(url, logo)
    this.usedRun = run
    this.tell()
  }

  private tell = (): void => [...this.listeners].forEach((listener) => listener())
}
