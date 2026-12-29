import { describe, expect, it, vi } from 'vitest'

import { TourController } from './tourController'
import { TourLogo } from './tourLogo'

const setup = (write: (image: Blob) => Promise<void> = async () => undefined) => {
  const tour = new TourController({ storage: null, isLayerOn: () => true })
  let made = 0
  const written = vi.fn(write)
  const logo = new TourLogo({ getTour: tour.getSnapshot, write: written, createUrl: () => `blob:${++made}` })
  const goToLogo = (): void => {
    tour.restart()
    while (tour.getSnapshot().step.id !== 'logo') tour.next()
  }
  return { tour, logo, written, goToLogo }
}
const picture = new Blob(['logo'])
const convert = async (): Promise<Blob> => picture

describe('TourLogo', () => {
  it('is only open on the Logo step', async () => {
    const { tour, logo, goToLogo } = setup()
    expect(logo.isOpen()).toBe(false)
    await expect(logo.upload(convert)).rejects.toThrow()
    goToLogo()
    expect(logo.isOpen()).toBe(true)
    tour.next()
    expect(logo.isOpen()).toBe(false)
    goToLogo()
    tour.skip()
    expect(logo.isOpen()).toBe(false)
  })

  it('takes one a tour, keeps it and gives its address', async () => {
    const { logo, written, goToLogo } = setup()
    goToLogo()
    const upload = logo.upload(convert)
    expect(logo.isOpen()).toBe(false)
    expect(await upload).toBe('blob:1')
    expect(logo.getUrl()).toBe('blob:1')
    expect(written).toHaveBeenCalledWith(picture)
    expect(logo.isOpen()).toBe(false)
    goToLogo()
    expect(logo.isOpen()).toBe(true)
  })

  it('can be tried again when the image could not be used', async () => {
    const { logo, written, goToLogo } = setup()
    goToLogo()
    await expect(logo.upload(async () => { throw new Error('too big') })).rejects.toThrow('too big')
    expect(written).not.toHaveBeenCalled()
    expect(logo.isOpen()).toBe(true)
  })

  it('still shows it where the browser blocks storage', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { logo, goToLogo } = setup(async () => { throw new Error('blocked') })
    goToLogo()
    expect(await logo.upload(convert)).toBe('blob:1')
    quiet.mockRestore()
  })
})
